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
let providerProfileId;
let tiendanubeProposalId;
let oauthConnectionId;
let taskId;
let seoAuditId;
let searchConsoleConnectionId;
let ubersuggestConnectionId;
let figmaConnectionId;
let qualityBeforeId;
let qualityAfterId;
let reportId;
let recoveryImportId;
const orchestrationRunIds = new Set();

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

async function waitForHealth(attempts = 40) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}/health`);
      if (response.ok) return json(response);
    } catch {
      // El contenedor puede estar iniciado antes de que Fastify escuche en loopback.
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
  }
  throw new Error("La API local no alcanzo estado saludable");
}

async function waitForRun(runId, expectedStatuses, attempts = 40) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
    const current = await json(await fetch(`${baseUrl}/v1/orchestration-runs/${runId}`, { headers: authHeaders }));
    if (expectedStatuses.includes(current.payload.run?.status)) return current.payload;
  }
  throw new Error(`El run ${runId} no alcanzo ${expectedStatuses.join(", ")}`);
}

try {
  const beforeGit = await gitSnapshot();
  const health = await waitForHealth();
  assert(health.response.ok && health.payload.status === "ok", "Fallo /health");

  const unauthorized = await fetch(`${baseUrl}/v1/system/privacy`);
  assert(unauthorized.status === 401, "Las rutas /v1 deben rechazar solicitudes sin token");

  const privacy = await json(await fetch(`${baseUrl}/v1/system/privacy`, { headers: authHeaders }));
  assert(privacy.response.ok && privacy.payload.mode === "local-only", "Politica local invalida");

  const previousRuns = await json(await fetch(`${baseUrl}/v1/orchestration-runs`, { headers: authHeaders }));
  for (const run of previousRuns.payload.runs) {
    if (!run.objective.startsWith("smoke-")) continue;
    if (!["completed", "failed", "cancelled", "rejected"].includes(run.status)) {
      await fetch(`${baseUrl}/v1/orchestration-runs/${run.id}/cancel`, { method: "POST", headers: authHeaders });
      await waitForRun(run.id, ["cancelled"]);
    }
    await fetch(`${baseUrl}/v1/orchestration-runs/${run.id}`, { method: "DELETE", headers: authHeaders });
  }

  const previousProfiles = await json(await fetch(`${baseUrl}/v1/provider-profiles`, { headers: authHeaders }));
  for (const profile of previousProfiles.payload.profiles) {
    if (profile.label.startsWith("smoke-")) {
      await fetch(`${baseUrl}/v1/provider-profiles/${profile.id}`, { method: "DELETE", headers: authHeaders });
    }
  }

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
      config: {
        authMode: "manual",
        storeId: "123456",
        userAgent: "Aplicacion IA smoke (smoke@example.test)"
      },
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

  const tiendanubeCapabilities = await json(await fetch(`${baseUrl}/v1/tiendanube/capabilities`, {
    headers: authHeaders
  }));
  assert(tiendanubeCapabilities.payload.apiVersion === "2025-03", "Version Tiendanube inesperada");
  assert(tiendanubeCapabilities.payload.inboundWebhooks === false, "Se habilitaron webhooks publicos");

  const proposalCreated = await json(await fetch(`${baseUrl}/v1/tiendanube/proposals`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      connectionId,
      resource: "products",
      operation: "update",
      resourceId: "123",
      payload: { name: { es: "Propuesta smoke" } }
    })
  }));
  assert(proposalCreated.response.status === 201, "No se creo propuesta Tiendanube");
  tiendanubeProposalId = proposalCreated.payload.proposal.id;
  const proposalHash = proposalCreated.payload.proposal.review_hash;
  const proposalApproved = await json(await fetch(`${baseUrl}/v1/tiendanube/proposals/${tiendanubeProposalId}/approve`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ reviewHash: proposalHash })
  }));
  assert(proposalApproved.payload.proposal.status === "approved", "No se aprobo propuesta Tiendanube");
  const proposalChanged = await json(await fetch(`${baseUrl}/v1/tiendanube/proposals/${tiendanubeProposalId}`, {
    method: "PATCH",
    headers: jsonHeaders,
    body: JSON.stringify({ payload: { name: { es: "Propuesta modificada" } } })
  }));
  assert(proposalChanged.payload.proposal.status === "review", "El cambio no invalido la aprobacion Tiendanube");
  assert(proposalChanged.payload.proposal.approved_hash === null, "Persistio un hash aprobado obsoleto");
  const proposalRejected = await json(await fetch(`${baseUrl}/v1/tiendanube/proposals/${tiendanubeProposalId}/reject`, {
    method: "POST", headers: authHeaders
  }));
  assert(proposalRejected.payload.proposal.status === "rejected", "No se rechazo la propuesta Tiendanube");
  const deletedProposal = await fetch(`${baseUrl}/v1/tiendanube/proposals/${tiendanubeProposalId}`, {
    method: "DELETE", headers: authHeaders
  });
  assert(deletedProposal.status === 204, "No se limpio propuesta Tiendanube");
  tiendanubeProposalId = undefined;

  const oauthConnection = await json(await fetch(`${baseUrl}/v1/connections`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      provider: "tiendanube",
      label: `smoke-oauth-${marker}`,
      config: {
        authMode: "oauth",
        appId: "12345",
        userAgent: "Aplicacion IA smoke (smoke@example.test)"
      },
      secrets: { clientSecret: `oauth-${temporarySecret}` }
    })
  }));
  assert(oauthConnection.response.status === 201, "No se creo conexion OAuth temporal");
  oauthConnectionId = oauthConnection.payload.id;
  const oauthStart = await json(await fetch(`${baseUrl}/v1/tiendanube/connections/${oauthConnectionId}/oauth/start`, {
    method: "POST", headers: authHeaders
  }));
  assert(oauthStart.payload.authorizationUrl.startsWith("https://www.tiendanube.com/apps/12345/authorize?"), "URL OAuth invalida");
  assert(oauthStart.payload.callbackUrl.startsWith("http://127.0.0.1:"), "Callback OAuth no es local");
  assert(!JSON.stringify(oauthStart.payload).includes(temporarySecret), "OAuth expuso un secreto");
  const deletedOauthConnection = await fetch(`${baseUrl}/v1/connections/${oauthConnectionId}`, {
    method: "DELETE", headers: authHeaders
  });
  assert(deletedOauthConnection.status === 204, "No se limpio conexion OAuth temporal");
  oauthConnectionId = undefined;

  const seoAudit = await json(await fetch(`${baseUrl}/v1/seo/audits`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      baseUrl: "https://shop.example/",
      urls: [
        {
          url: "/products/demo",
          source: "tiendanube",
          status: 200,
          html: '<html><head><title>Producto demo</title><meta name="description" content="Descripcion"><link rel="canonical" href="https://shop.example/products/demo"><script type="application/ld+json">{"@type":"Product"}</script></head><body><main><h1>Producto demo</h1></main></body></html>'
        },
        { url: "/search?q=demo", source: "crawl", status: 200 }
      ],
      sitemapUrl: "https://shop.example/sitemap.xml",
      sitemapXml: '<urlset><url><loc>https://shop.example/products/demo</loc></url><url><loc>https://shop.example/categories/all</loc></url></urlset>'
    })
  }));
  assert(seoAudit.response.status === 201, "No se creo auditoria SEO local");
  seoAuditId = seoAudit.payload.audit.id;
  assert(seoAudit.payload.audit.summary.total === 3, "Inventario SEO no deduplico fuentes");
  assert(seoAudit.payload.audit.summary.recommendations.no_indexar === 1, "Busqueda interna no fue no_indexar");
  assert(seoAudit.payload.records.every((record) => record.reasons.includes("search_console_verification_pending")), "SEO afirmo indexacion sin GSC");

  const searchConsoleConnection = await json(await fetch(`${baseUrl}/v1/connections`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      provider: "google-search-console",
      label: `smoke-gsc-${marker}`,
      config: { clientId: "1234567890-example.apps.googleusercontent.com", authMode: "oauth-pkce" },
      secrets: {}
    })
  }));
  assert(searchConsoleConnection.response.status === 201, "No se creo conexion GSC");
  searchConsoleConnectionId = searchConsoleConnection.payload.id;
  const gscStart = await json(await fetch(`${baseUrl}/v1/search-console/connections/${searchConsoleConnectionId}/oauth/start`, {
    method: "POST", headers: authHeaders
  }));
  assert(gscStart.payload.authorizationUrl.startsWith("https://accounts.google.com/o/oauth2/v2/auth?"), "OAuth GSC no usa Google");
  assert(gscStart.payload.authorizationUrl.includes("code_challenge_method=S256"), "OAuth GSC no usa PKCE S256");
  assert(gscStart.payload.authorizationUrl.includes("webmasters.readonly"), "OAuth GSC no es readonly");

  const ubersuggestConnection = await json(await fetch(`${baseUrl}/v1/connections`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ provider: "ubersuggest", label: `smoke-ubersuggest-${marker}`, config: {}, secrets: {} })
  }));
  assert(ubersuggestConnection.response.status === 201, "No se creo conexion Ubersuggest");
  ubersuggestConnectionId = ubersuggestConnection.payload.id;
  const ubersuggestStart = await json(await fetch(`${baseUrl}/v1/ubersuggest/connections/${ubersuggestConnectionId}/oauth/start`, {
    headers: authHeaders
  }));
  assert(ubersuggestStart.payload.endpoint === "https://ubersuggest-mcp.neilpatelapi.com/mcp", "Endpoint MCP no oficial");
  const fakeMcpToken = `mcp-${temporarySecret}-long-enough`;
  const mcpSession = await json(await fetch(`${baseUrl}/v1/ubersuggest/connections/${ubersuggestConnectionId}/oauth/session`, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify({ accessToken: fakeMcpToken })
  }));
  assert(mcpSession.payload.status === "connected", "No se guardo sesion MCP local");
  const connectionsAfterSeo = await json(await fetch(`${baseUrl}/v1/connections`, { headers: authHeaders }));
  assert(!JSON.stringify(connectionsAfterSeo.payload).includes(fakeMcpToken), "Listado expuso token MCP");

  const figmaConnection = await json(await fetch(`${baseUrl}/v1/connections`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      provider: "figma",
      label: `smoke-figma-${marker}`,
      config: { authMode: "oauth", clientId: "figma-client-smoke", includeVariables: false },
      secrets: { clientSecret: `figma-${temporarySecret}` }
    })
  }));
  assert(figmaConnection.response.status === 201, "No se creo conexion Figma OAuth");
  figmaConnectionId = figmaConnection.payload.id;
  const figmaOauth = await json(await fetch(`${baseUrl}/v1/figma/connections/${figmaConnectionId}/oauth/start`, {
    method: "POST", headers: authHeaders
  }));
  assert(figmaOauth.payload.authorizationUrl.startsWith("https://www.figma.com/oauth?"), "OAuth Figma no usa host oficial");
  assert(figmaOauth.payload.authorizationUrl.includes("code_challenge_method=S256"), "OAuth Figma no usa PKCE S256");
  assert(figmaOauth.payload.scopes.length === 1 && figmaOauth.payload.scopes[0] === "file_content:read", "OAuth Figma excede scope minimo");
  assert(figmaOauth.payload.browser === "external", "OAuth Figma no exige navegador externo");
  assert(!JSON.stringify(figmaOauth.payload).includes(temporarySecret), "OAuth Figma expuso client secret");

  await fetch(`${baseUrl}/v1/seo/audits/${seoAuditId}`, { method: "DELETE", headers: authHeaders });
  seoAuditId = undefined;
  await fetch(`${baseUrl}/v1/connections/${searchConsoleConnectionId}`, { method: "DELETE", headers: authHeaders });
  searchConsoleConnectionId = undefined;
  await fetch(`${baseUrl}/v1/connections/${ubersuggestConnectionId}`, { method: "DELETE", headers: authHeaders });
  ubersuggestConnectionId = undefined;
  await fetch(`${baseUrl}/v1/connections/${figmaConnectionId}`, { method: "DELETE", headers: authHeaders });
  figmaConnectionId = undefined;

  const qualityProfile = {
    device: "mobile", viewportWidth: 390, viewportHeight: 844,
    networkProfile: "slow-4g", cacheMode: "cold", source: "synthetic", runs: 3
  };
  const qualityBefore = await json(await fetch(`${baseUrl}/v1/quality/audits`, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify({
      targetUrl: `https://shop.example/products/demo?token=${temporarySecret}`,
      profile: qualityProfile,
      metrics: [
        { name: "lcp", value: 4500, scope: "lab" },
        { name: "tbt", value: 650, scope: "lab" },
        { name: "inp", value: 180, scope: "field", percentile: 75 }
      ],
      requests: [
        { url: "https://shop.example/app.js?v=1", method: "GET", resourceType: "script", startMs: 0, endMs: 200, encodedBytes: 300000, status: 200 },
        { url: "https://shop.example/app.js?v=1", method: "GET", resourceType: "script", startMs: 210, endMs: 300, encodedBytes: 300000, status: 200 }
      ],
      accessibilityIssues: [{ ruleId: "button-name", impact: "serious", wcagTags: ["wcag412"], nodeCount: 1 }],
      manualAccessibility: [{ check: "keyboard", status: "pending" }],
      viewports: [{ width: 390, height: 844, scrollWidth: 430 }],
      observedAt: "2026-12-01T00:00:00.000Z"
    })
  }));
  assert(qualityBefore.response.status === 201, "No se creo linea base de calidad");
  qualityBeforeId = qualityBefore.payload.audit.id;
  assert(!JSON.stringify(qualityBefore.payload).includes(temporarySecret), "Auditoria persistio valor privado de query");
  assert(qualityBefore.payload.audit.network_summary.duplicateGroups.length === 1, "No detecto solicitud duplicada");
  assert(qualityBefore.payload.audit.accessibility_summary.certification === "not_a_wcag_conformance_certification", "Auditoria certifico WCAG indebidamente");

  const qualityAfter = await json(await fetch(`${baseUrl}/v1/quality/audits`, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify({
      targetUrl: `https://shop.example/products/demo?token=${temporarySecret}`,
      profile: qualityProfile,
      metrics: [
        { name: "lcp", value: 3000, scope: "lab" },
        { name: "tbt", value: 300, scope: "lab" },
        { name: "inp", value: 180, scope: "field", percentile: 75 }
      ],
      requests: [{ url: "https://shop.example/app.js?v=1", method: "GET", resourceType: "script", startMs: 0, endMs: 180, encodedBytes: 250000, status: 200 }],
      accessibilityIssues: [],
      manualAccessibility: [{ check: "keyboard", status: "passed" }],
      viewports: [{ width: 390, height: 844, scrollWidth: 390 }],
      observedAt: "2026-12-02T00:00:00.000Z"
    })
  }));
  assert(qualityAfter.response.status === 201, "No se creo auditoria posterior");
  qualityAfterId = qualityAfter.payload.audit.id;
  const qualityComparison = await json(await fetch(`${baseUrl}/v1/quality/comparisons`, {
    method: "POST", headers: jsonHeaders,
    body: JSON.stringify({ beforeAuditId: qualityBeforeId, afterAuditId: qualityAfterId })
  }));
  assert(qualityComparison.response.status === 201, "No se compararon auditorias equivalentes");
  assert(qualityComparison.payload.comparison.result.metricDeltas.find((metric) => metric.name === "lcp")?.delta === -1500, "Delta LCP incorrecto");
  assert(qualityComparison.payload.comparison.result.inpFromTbt === false, "Comparacion confundio TBT con INP");

  const qualityReport = await json(await fetch(`${baseUrl}/v1/reports`, {
    method: "POST", headers: jsonHeaders,
    body: JSON.stringify({ sourceKind: "quality", sourceId: qualityBeforeId, title: "Reporte smoke de calidad" })
  }));
  assert(qualityReport.response.status === 201, "No se creo reporte de calidad");
  reportId = qualityReport.payload.report.id;
  assert(qualityReport.payload.artifacts.length === 3, "El reporte no genero tres artefactos");
  assert(!JSON.stringify(qualityReport.payload).includes(temporarySecret), "El reporte expuso un secreto de la fuente");
  for (const format of ["json", "markdown", "html"]) {
    const artifact = await fetch(`${baseUrl}/v1/reports/${reportId}/artifacts/${format}`, { headers: authHeaders });
    const contents = await artifact.text();
    assert(artifact.status === 200, `No se descargo artefacto ${format}`);
    assert(!contents.includes(temporarySecret), `Artefacto ${format} expuso secreto`);
    assert(artifact.headers.get("x-content-type-options") === "nosniff", `Artefacto ${format} sin nosniff`);
    if (format === "html") {
      assert(contents.includes("Content-Security-Policy"), "HTML sin CSP");
      assert(!contents.includes("<script"), "HTML contiene script activo");
    }
  }
  const reportDetail = await json(await fetch(`${baseUrl}/v1/reports/${reportId}`, { headers: authHeaders }));
  assert(reportDetail.response.ok && reportDetail.payload.artifacts.length === 3, "Manifiesto de reporte incompleto");
  await fetch(`${baseUrl}/v1/reports/${reportId}`, { method: "DELETE", headers: authHeaders });
  reportId = undefined;
  await fetch(`${baseUrl}/v1/quality/audits/${qualityBeforeId}`, { method: "DELETE", headers: authHeaders });
  qualityBeforeId = undefined;
  await fetch(`${baseUrl}/v1/quality/audits/${qualityAfterId}`, { method: "DELETE", headers: authHeaders });
  qualityAfterId = undefined;

  const createdProfile = await json(await fetch(`${baseUrl}/v1/provider-profiles`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({
      provider: "mock",
      label: `smoke-${marker}`,
      model: "mock-v1",
      config: { prefix: "smoke" }
    })
  }));
  assert(createdProfile.response.status === 201, "No se pudo crear el perfil mock");
  providerProfileId = createdProfile.payload.profile.id;
  const rejectedSecretConfig = await fetch(`${baseUrl}/v1/provider-profiles`, {
    method: "POST",
    headers: jsonHeaders,
    body: JSON.stringify({ provider: "mock", label: "invalid", model: "mock-v1", config: { apiKey: temporarySecret } })
  });
  assert(rejectedSecretConfig.status === 400, "Un perfil acepto un secreto dentro de config");
  const updatedProfile = await json(await fetch(`${baseUrl}/v1/provider-profiles/${providerProfileId}`, {
    method: "PATCH",
    headers: jsonHeaders,
    body: JSON.stringify({ label: `smoke-${marker}-updated` })
  }));
  assert(updatedProfile.payload.profile.label.endsWith("-updated"), "No se actualizo el perfil mock");

  const mainRunRequest = {
    idempotencyKey: `smoke-main-${marker}`,
    objective: `smoke-main-${marker}`,
    requireIndependentReview: true,
    maxInputTokens: 100,
    maxOutputTokens: 100,
    steps: [
      {
        key: "analyze",
        agentId: "orchestrator",
        providerProfileId,
        prompt: "analizar [usage:5,3]",
        tools: ["context.read"]
      },
      {
        key: "review",
        agentId: "reviewer",
        providerProfileId,
        dependsOn: ["analyze"],
        prompt: "revisar [fail-until:1] [usage:4,2]",
        tools: ["diff.inspect"],
        requiresApproval: true,
        maxAttempts: 2
      }
    ]
  };
  const createdRun = await json(await fetch(`${baseUrl}/v1/orchestration-runs`, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify(mainRunRequest)
  }));
  assert(createdRun.response.status === 202, "No se pudo crear el run principal");
  const mainRunId = createdRun.payload.run.id;
  orchestrationRunIds.add(mainRunId);

  const repeatedRun = await json(await fetch(`${baseUrl}/v1/orchestration-runs`, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify(mainRunRequest)
  }));
  assert(repeatedRun.payload.run.id === mainRunId, "La idempotencia creo otro run");

  const waitingRun = await waitForRun(mainRunId, ["waiting_approval"]);
  const reviewStep = waitingRun.steps.find((step) => step.step_key === "review");
  assert(reviewStep?.attempt_count === 2, "El paso no reintento el fallo mock");
  assert(reviewStep?.output?.structured?.dependencies?.analyze, "No se propago la salida dependiente");
  assert(waitingRun.events.some((event) => event.event_type === "step.retry"), "Falta evento de reintento");

  const approvedRun = await json(await fetch(`${baseUrl}/v1/orchestration-runs/${mainRunId}/steps/review/approve`, {
    method: "POST", headers: authHeaders
  }));
  assert(approvedRun.response.status === 202, "No se aprobo el gate");
  const completedRun = await waitForRun(mainRunId, ["completed"]);
  assert(completedRun.run.used_input_tokens === 9, "Conteo de tokens de entrada incorrecto");
  assert(completedRun.run.used_output_tokens === 5, "Conteo de tokens de salida incorrecto");

  async function createSingleRun(kind, step, budgets = { input: 100, output: 100 }) {
    const result = await json(await fetch(`${baseUrl}/v1/orchestration-runs`, {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({
        idempotencyKey: `smoke-${kind}-${marker}`,
        objective: `smoke-${kind}-${marker}`,
        maxInputTokens: budgets.input,
        maxOutputTokens: budgets.output,
        steps: [{
          key: kind,
          agentId: "orchestrator",
          providerProfileId,
          tools: ["context.read"],
          ...step
        }]
      })
    }));
    assert(result.response.status === 202, `No se creo el run ${kind}`);
    orchestrationRunIds.add(result.payload.run.id);
    return result.payload.run.id;
  }

  const cancelRunId = await createSingleRun("cancel", { prompt: "esperar [delay:5000]" });
  await waitForRun(cancelRunId, ["running"]);
  await fetch(`${baseUrl}/v1/orchestration-runs/${cancelRunId}/cancel`, { method: "POST", headers: authHeaders });
  await waitForRun(cancelRunId, ["cancelled"]);

  const budgetRunId = await createSingleRun("budget", { prompt: "exceder [usage:101,1]" }, { input: 10, output: 10 });
  const budgetRun = await waitForRun(budgetRunId, ["failed"]);
  assert(budgetRun.steps[0].error?.code === "token_budget_exceeded", "No se aplico el presupuesto");
  assert(budgetRun.run.used_input_tokens === 101, "No se contabilizo el uso que excedio el presupuesto");

  const timeoutRunId = await createSingleRun("timeout", {
    prompt: "demorar [delay:1500]",
    timeoutMs: 1000,
    maxAttempts: 1
  });
  const timeoutRun = await waitForRun(timeoutRunId, ["failed"], 60);
  assert(timeoutRun.steps[0].error?.code === "provider_timeout", "No se aplico el timeout");

  const rejectRunId = await createSingleRun("reject", { prompt: "revisar", requiresApproval: true });
  await waitForRun(rejectRunId, ["waiting_approval"]);
  const rejectedRun = await json(await fetch(`${baseUrl}/v1/orchestration-runs/${rejectRunId}/steps/reject/reject`, {
    method: "POST", headers: authHeaders
  }));
  assert(rejectedRun.payload.run.status === "rejected", "El rechazo no cerro el run");

  const exported = await json(await fetch(`${baseUrl}/v1/export`, { headers: authHeaders }));
  const exportedConnection = exported.payload.connections.find((item) => item.label === `smoke-${marker}`);
  assert(exported.payload.privacy.secretsIncluded === false, "La exportacion declara secretos");
  assert(exported.payload.privacy.localPathsIncluded === false, "La exportacion declara rutas locales");
  assert(exportedConnection?.reconnectRequired === true, "La exportacion no exige reconexion");
  assert(exported.payload.providerProfiles.every((profile) => profile.enabled === false), "La exportacion activo perfiles");
  assert(!JSON.stringify(exported.payload).includes(temporarySecret), "La exportacion filtro el secreto");

  const rejectedPortableSecret = await fetch(`${baseUrl}/v1/recovery/imports`, {
    method: "POST", headers: jsonHeaders,
    body: JSON.stringify({
      ...exported.payload,
      connections: exported.payload.connections.map((connection, index) =>
        index === 0 ? { ...connection, config: { ...connection.config, accessToken: temporarySecret } } : connection)
    })
  });
  assert(rejectedPortableSecret.status === 400, "La importacion acepto un secreto portable");
  const importedPortable = await json(await fetch(`${baseUrl}/v1/recovery/imports`, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify(exported.payload)
  }));
  assert(importedPortable.response.status === 201, "No se importo configuracion portable");
  recoveryImportId = importedPortable.payload.importId;
  const repeatedPortable = await json(await fetch(`${baseUrl}/v1/recovery/imports`, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify({ ...exported.payload, exportedAt: new Date().toISOString() })
  }));
  assert(repeatedPortable.response.status === 200 && repeatedPortable.payload.idempotent === true, "Importacion no fue idempotente");
  assert(repeatedPortable.payload.importId === recoveryImportId, "Importacion idempotente cambio de ID");
  const [connectionsAfterImport, profilesAfterImport] = await Promise.all([
    json(await fetch(`${baseUrl}/v1/connections`, { headers: authHeaders })),
    json(await fetch(`${baseUrl}/v1/provider-profiles`, { headers: authHeaders }))
  ]);
  for (const id of importedPortable.payload.summary.connectionIds) {
    const imported = connectionsAfterImport.payload.connections.find((connection) => connection.id === id);
    assert(imported?.status === "disconnected" && imported.has_secrets === false, "Conexion importada no quedo desconectada");
  }
  for (const id of importedPortable.payload.summary.profileIds) {
    const imported = profilesAfterImport.payload.profiles.find((profile) => profile.id === id);
    assert(imported?.enabled === false, "Perfil importado quedo habilitado");
  }
  const importedTiendanubeIndex = exported.payload.connections.findIndex((connection) => connection.provider === "tiendanube");
  if (importedTiendanubeIndex >= 0) {
    const reconnect = await json(await fetch(
      `${baseUrl}/v1/connections/${importedPortable.payload.summary.connectionIds[importedTiendanubeIndex]}/reconnect`,
      { method: "POST", headers: jsonHeaders, body: JSON.stringify({ secrets: { accessToken: temporarySecret } }) }
    ));
    assert(reconnect.response.ok && reconnect.payload.status === "configured", "No se reconecto conexion importada");
    assert(!JSON.stringify(reconnect.payload).includes(temporarySecret), "La reconexion expuso el secreto");
  }
  const rolledBack = await json(await fetch(`${baseUrl}/v1/recovery/imports/${recoveryImportId}`, {
    method: "DELETE", headers: authHeaders
  }));
  assert(rolledBack.payload.status === "rolled_back", "No se revirtio importacion portable");
  const purgedPortable = await fetch(`${baseUrl}/v1/recovery/imports/${recoveryImportId}?purge=true`, { method: "DELETE", headers: authHeaders });
  assert(purgedPortable.status === 204, "No se purgo historial de importacion portable");
  recoveryImportId = undefined;

  const projectRecovery = await json(await fetch(`${baseUrl}/v1/recovery/imports`, {
    method: "POST", headers: jsonHeaders,
    body: JSON.stringify({
      schemaVersion: 2,
      exportedAt: new Date().toISOString(),
      privacy: { secretsIncluded: false, deviceDataIncluded: false, localPathsIncluded: false, reconnectOnNewDevice: true },
      connections: [],
      projects: [{ name: `recovery-${marker}`, remoteOrigin: "https://example.invalid/expected.git", pushPolicy: "manual", reselectPath: true }],
      providerProfiles: []
    })
  }));
  assert(projectRecovery.response.status === 201, "No se importo proyecto pendiente");
  recoveryImportId = projectRecovery.payload.importId;
  const recoveryDetail = await json(await fetch(`${baseUrl}/v1/recovery/imports/${recoveryImportId}`, { headers: authHeaders }));
  const pendingSelection = recoveryDetail.payload.projectSelections[0];
  assert(pendingSelection?.status === "pending" && !pendingSelection.project_id, "Proyecto importado no quedo pendiente");
  const remoteMismatch = await fetch(`${baseUrl}/v1/recovery/projects/${pendingSelection.id}/select`, {
    method: "POST", headers: jsonHeaders, body: JSON.stringify({ path: process.cwd() })
  });
  assert(remoteMismatch.status === 409, "La recuperacion acepto un remoto Git distinto sin confirmacion");
  const purgedProjectRecovery = await fetch(`${baseUrl}/v1/recovery/imports/${recoveryImportId}?purge=true`, { method: "DELETE", headers: authHeaders });
  assert(purgedProjectRecovery.status === 204, "No se purgo historial de proyecto pendiente");
  recoveryImportId = undefined;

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
  taskId = queued.payload.id;

  let task;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 250));
    const current = await json(await fetch(`${baseUrl}/v1/tasks/${queued.payload.id}`, { headers: authHeaders }));
    task = current.payload;
    if (["completed", "failed", "cancelled"].includes(task.status)) break;
  }
  assert(task?.status === "completed", `La tarea termino con estado ${task?.status ?? "desconocido"}`);
  assert(task.events.some((event) => event.event_type === "completed"), "Falta evento completed");
  const taskReport = await json(await fetch(`${baseUrl}/v1/reports`, {
    method: "POST", headers: jsonHeaders,
    body: JSON.stringify({ sourceKind: "task", sourceId: taskId })
  }));
  assert(taskReport.response.status === 201, "No se creo reporte de tarea");
  reportId = taskReport.payload.report.id;
  assert(!JSON.stringify(taskReport.payload).includes("acceptedInput"), "El reporte copio salida arbitraria de tarea");
  await fetch(`${baseUrl}/v1/reports/${reportId}`, { method: "DELETE", headers: authHeaders });
  reportId = undefined;
  const deletedTask = await fetch(`${baseUrl}/v1/tasks/${taskId}`, { method: "DELETE", headers: authHeaders });
  assert(deletedTask.status === 204, "No se limpio la tarea temporal");
  taskId = undefined;

  const afterGit = await gitSnapshot();
  assert(afterGit.head === beforeGit.head, "La inspeccion modifico HEAD");
  assert(afterGit.status === beforeGit.status, "La inspeccion modifico el indice o worktree");

  console.log(JSON.stringify({
    status: "ok",
    checks: [
      "health",
      "local-auth",
      "encrypted-connection",
      "tiendanube-local-connection-and-capabilities",
      "tiendanube-proposal-approval-invalidation",
      "tiendanube-oauth-state",
      "seo-inventory-classification",
      "search-console-pkce-readonly",
      "ubersuggest-official-mcp-session",
      "figma-oauth-pkce-minimal-scope",
      "performance-quality-comparison",
      "reports-artifacts-provenance",
      "portable-recovery-idempotent",
      "secret-free-export",
      "read-only-git-project",
      "isolated-git-workspace",
      "approval-hash-invalidation",
      "private-workspace-commit",
      "queued-task",
      "orchestration-idempotency",
      "dag-context-and-retry",
      "human-approval-and-rejection",
      "cancellation-timeout-budget"
    ]
  }));
} finally {
  if (seoAuditId) {
    await fetch(`${baseUrl}/v1/seo/audits/${seoAuditId}`, { method: "DELETE", headers: authHeaders });
  }
  if (searchConsoleConnectionId) {
    await fetch(`${baseUrl}/v1/connections/${searchConsoleConnectionId}`, { method: "DELETE", headers: authHeaders });
  }
  if (ubersuggestConnectionId) {
    await fetch(`${baseUrl}/v1/connections/${ubersuggestConnectionId}`, { method: "DELETE", headers: authHeaders });
  }
  if (figmaConnectionId) {
    await fetch(`${baseUrl}/v1/connections/${figmaConnectionId}`, { method: "DELETE", headers: authHeaders });
  }
  if (qualityBeforeId) {
    await fetch(`${baseUrl}/v1/quality/audits/${qualityBeforeId}`, { method: "DELETE", headers: authHeaders });
  }
  if (qualityAfterId) {
    await fetch(`${baseUrl}/v1/quality/audits/${qualityAfterId}`, { method: "DELETE", headers: authHeaders });
  }
  if (reportId) {
    await fetch(`${baseUrl}/v1/reports/${reportId}`, { method: "DELETE", headers: authHeaders });
  }
  if (recoveryImportId) {
    await fetch(`${baseUrl}/v1/recovery/imports/${recoveryImportId}?purge=true`, { method: "DELETE", headers: authHeaders });
  }
  if (taskId) {
    await fetch(`${baseUrl}/v1/tasks/${taskId}`, { method: "DELETE", headers: authHeaders });
  }
  if (tiendanubeProposalId) {
    await fetch(`${baseUrl}/v1/tiendanube/proposals/${tiendanubeProposalId}/reject`, {
      method: "POST", headers: authHeaders
    });
    await fetch(`${baseUrl}/v1/tiendanube/proposals/${tiendanubeProposalId}`, {
      method: "DELETE", headers: authHeaders
    });
  }
  if (oauthConnectionId) {
    await fetch(`${baseUrl}/v1/connections/${oauthConnectionId}`, { method: "DELETE", headers: authHeaders });
  }
  for (const runId of orchestrationRunIds) {
    await fetch(`${baseUrl}/v1/orchestration-runs/${runId}`, { method: "DELETE", headers: authHeaders });
  }
  if (providerProfileId) {
    await fetch(`${baseUrl}/v1/provider-profiles/${providerProfileId}`, { method: "DELETE", headers: authHeaders });
  }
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


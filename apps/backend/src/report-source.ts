import type { Database } from "./database.js";
import type { EvidenceLevel, ReportSnapshot, ReportSourceKind } from "./report-engine.js";

export class ReportSourceError extends Error {
  constructor(readonly code: string) { super(code); }
}

function iso(value: unknown): string {
  if (value instanceof Date) return value.toISOString();
  const parsed = new Date(String(value));
  return Number.isNaN(parsed.getTime()) ? new Date(0).toISOString() : parsed.toISOString();
}

function countBy(rows: Array<Record<string, unknown>>, key: string) {
  return Object.fromEntries(rows.map((row) => [String(row[key]), Number(row.count)]));
}

async function one(database: Database, sql: string, id: string) {
  const result = await database.query<Record<string, unknown>>(sql, [id]);
  if (!result.rowCount) throw new ReportSourceError("report_source_not_found");
  return result.rows[0]!;
}

export async function loadReportSnapshot(database: Database, kind: ReportSourceKind, id: string): Promise<{
  defaultTitle: string;
  defaultSummary: string;
  snapshot: ReportSnapshot;
}> {
  if (kind === "task") {
    const source = await one(database,
      "SELECT id, agent_id, status, timeout_ms, created_at, started_at, finished_at FROM tasks WHERE id = $1", id);
    const events = await database.query<Record<string, unknown>>(
      "SELECT event_type, count(*)::int AS count, min(created_at) AS first_at, max(created_at) AS last_at FROM task_events WHERE task_id = $1 GROUP BY event_type ORDER BY event_type", [id]);
    return {
      defaultTitle: `Tarea ${source.agent_id}`,
      defaultSummary: `Estado local ${source.status}; ${events.rows.reduce((total, row) => total + Number(row.count), 0)} eventos registrados.`,
      snapshot: {
        status: String(source.status), observedAt: iso(source.finished_at ?? source.started_at ?? source.created_at),
        evidenceLevel: "verified_by_tool",
        overview: { agentId: source.agent_id, timeoutMs: source.timeout_ms, createdAt: iso(source.created_at), startedAt: source.started_at ? iso(source.started_at) : null, finishedAt: source.finished_at ? iso(source.finished_at) : null },
        sections: [{ id: "events", title: "Eventos", data: events.rows.map((row) => ({ eventType: row.event_type, count: row.count, firstAt: iso(row.first_at), lastAt: iso(row.last_at) })) }],
        limitations: ["El reporte confirma estados y eventos locales; no valida por si mismo la exactitud del resultado del agente."]
      }
    };
  }

  if (kind === "seo") {
    const source = await one(database,
      "SELECT id, base_url, status, summary, created_at, finished_at FROM seo_audits WHERE id = $1", id);
    const [recommendations, certainties, pageTypes, external] = await Promise.all([
      database.query<Record<string, unknown>>("SELECT recommendation, count(*)::int AS count FROM seo_url_records WHERE audit_id = $1 GROUP BY recommendation ORDER BY recommendation", [id]),
      database.query<Record<string, unknown>>("SELECT certainty, count(*)::int AS count FROM seo_url_records WHERE audit_id = $1 GROUP BY certainty ORDER BY certainty", [id]),
      database.query<Record<string, unknown>>("SELECT page_type, count(*)::int AS count FROM seo_url_records WHERE audit_id = $1 GROUP BY page_type ORDER BY page_type", [id]),
      database.query<Record<string, unknown>>("SELECT provider, evidence_type, count(*)::int AS count, max(observed_at) AS observed_at FROM seo_external_evidence WHERE audit_id = $1 GROUP BY provider, evidence_type ORDER BY provider, evidence_type", [id])
    ]);
    return {
      defaultTitle: "Auditoria SEO",
      defaultSummary: `Auditoria ${source.status} para ${source.base_url}.`,
      snapshot: {
        status: String(source.status), observedAt: iso(source.finished_at ?? source.created_at),
        evidenceLevel: "requires_external_verification",
        overview: { baseUrl: source.base_url, summary: source.summary, recommendations: countBy(recommendations.rows, "recommendation") },
        sections: [
          { id: "certainty", title: "Certeza", data: countBy(certainties.rows, "certainty") },
          { id: "page-types", title: "Tipos de pagina", data: countBy(pageTypes.rows, "page_type") },
          { id: "external-evidence", title: "Evidencia externa", data: external.rows.map((row) => ({ provider: row.provider, evidenceType: row.evidence_type, count: row.count, observedAt: iso(row.observed_at) })) }
        ],
        limitations: ["Las recomendaciones SEO no equivalen a indexacion confirmada.", "Los payloads externos y las URLs individuales se omiten del artefacto."]
      }
    };
  }

  if (kind === "quality") {
    const source = await one(database,
      "SELECT id, target_url, status, profile, metrics, network_summary, accessibility_summary, responsive_summary, findings, evidence_summary, observed_at FROM quality_audits WHERE id = $1", id);
    const network = source.network_summary as Record<string, unknown>;
    const accessibility = source.accessibility_summary as Record<string, unknown>;
    const responsive = source.responsive_summary as Record<string, unknown>;
    const findings = Array.isArray(source.findings) ? source.findings as Array<Record<string, unknown>> : [];
    const comparisons = await database.query<Record<string, unknown>>(
      "SELECT status, result, created_at FROM quality_comparisons WHERE before_audit_id = $1 OR after_audit_id = $1 ORDER BY created_at", [id]);
    return {
      defaultTitle: "Rendimiento y calidad",
      defaultSummary: `${(source.metrics as unknown[]).length} metricas y ${findings.length} hallazgos para ${source.target_url}.`,
      snapshot: {
        status: String(source.status), observedAt: iso(source.observed_at), evidenceLevel: "verified_by_tool",
        overview: {
          targetUrl: source.target_url, profile: source.profile, metrics: source.metrics,
          network: { requestCount: network.requestCount, totalBytes: network.totalBytes, transferredBytes: network.transferredBytes, thirdParty: network.thirdParty, redirects: network.redirects, maxChainDepth: network.maxChainDepth, duplicateGroupCount: Array.isArray(network.duplicateGroups) ? network.duplicateGroups.length : 0 },
          accessibility: { automatedIssueCount: accessibility.automatedIssueCount, rulesFailed: accessibility.rulesFailed, certification: accessibility.certification },
          responsive: { testedWidths: responsive.testedWidths, requiresManualZoomAndInteraction: responsive.requiresManualZoomAndInteraction }
        },
        sections: [
          { id: "findings", title: "Hallazgos", data: findings.map((finding) => ({ id: finding.id, category: finding.category, severity: finding.severity, evidenceLevel: finding.evidenceLevel, message: finding.message })) },
          { id: "comparisons", title: "Comparaciones", data: comparisons.rows }
        ],
        limitations: ["Los deltas medidos no prueban causalidad.", "Se omiten solicitudes, huellas de URL y evidencia de red cruda.", "Accesibilidad automatizada no es una certificacion WCAG."]
      }
    };
  }

  if (kind === "workspace") {
    const source = await one(database,
      `SELECT w.id, w.status, w.branch_name, w.base_sha, w.allowed_paths, w.push_policy, w.review_hash,
              w.approved_hash, w.commit_sha, w.created_at, w.reviewed_at, w.approved_at, w.committed_at,
              w.pushed_at, p.name AS project_name
       FROM workspaces w JOIN projects p ON p.id = w.project_id WHERE w.id = $1`, id);
    return {
      defaultTitle: `Cambios Git — ${source.project_name}`,
      defaultSummary: `Workspace ${source.status} en ${source.branch_name}.`,
      snapshot: {
        status: String(source.status), observedAt: iso(source.pushed_at ?? source.committed_at ?? source.reviewed_at ?? source.created_at), evidenceLevel: "verified_by_tool",
        overview: { projectName: source.project_name, branchName: source.branch_name, pushPolicy: source.push_policy, allowedPaths: source.allowed_paths },
        sections: [
          { id: "changes", title: "Cambios", data: { baseSha: source.base_sha, commitSha: source.commit_sha } },
          { id: "decisions", title: "Aprobaciones", data: { reviewHash: source.review_hash, approvedHash: source.approved_hash, reviewedAt: source.reviewed_at ? iso(source.reviewed_at) : null, approvedAt: source.approved_at ? iso(source.approved_at) : null, committedAt: source.committed_at ? iso(source.committed_at) : null, pushedAt: source.pushed_at ? iso(source.pushed_at) : null } }
        ],
        limitations: ["El reporte no publica, revierte ni vuelve a inspeccionar el repositorio."]
      }
    };
  }

  if (kind === "orchestration") {
    const source = await one(database,
      "SELECT id, status, require_independent_review, max_input_tokens, max_output_tokens, used_input_tokens, used_output_tokens, created_at, started_at, finished_at FROM orchestration_runs WHERE id = $1", id);
    const [steps, events] = await Promise.all([
      database.query<Record<string, unknown>>("SELECT step_key, sequence, agent_id, status, dependencies, tool_names, requires_approval, attempt_count, max_attempts, timeout_ms, usage, created_at, started_at, finished_at FROM orchestration_steps WHERE run_id = $1 ORDER BY sequence", [id]),
      database.query<Record<string, unknown>>("SELECT event_type, count(*)::int AS count, min(created_at) AS first_at, max(created_at) AS last_at FROM orchestration_events WHERE run_id = $1 GROUP BY event_type ORDER BY event_type", [id])
    ]);
    return {
      defaultTitle: "Ejecucion multiagente",
      defaultSummary: `Orquestacion ${source.status} con ${steps.rowCount} pasos.`,
      snapshot: {
        status: String(source.status), observedAt: iso(source.finished_at ?? source.started_at ?? source.created_at), evidenceLevel: "verified_by_tool",
        overview: { independentReview: source.require_independent_review, tokenBudget: { input: source.max_input_tokens, output: source.max_output_tokens }, tokenUsage: { input: source.used_input_tokens, output: source.used_output_tokens } },
        sections: [
          { id: "steps", title: "Pasos", data: steps.rows },
          { id: "decisions", title: "Eventos y decisiones", data: events.rows.map((row) => ({ eventType: row.event_type, count: row.count, firstAt: iso(row.first_at), lastAt: iso(row.last_at) })) }
        ],
        limitations: ["Prompts, respuestas y payloads de eventos se omiten para evitar datos sensibles.", "El estado del run no sustituye una revision tecnica del resultado."]
      }
    };
  }

  if (kind === "figma") {
    const source = await one(database,
      "SELECT id, source_url, node_id, status, file_metadata, review_hash, approved_hash, observed_at, approved_at FROM figma_inspections WHERE id = $1", id);
    return {
      defaultTitle: "Contexto Figma a Tiendanube",
      defaultSummary: `Inspeccion Figma ${source.status}${source.node_id ? ` para nodo ${source.node_id}` : ""}.`,
      snapshot: {
        status: String(source.status), observedAt: iso(source.observed_at), evidenceLevel: "code_hypothesis",
        overview: { sourceUrl: source.source_url, nodeId: source.node_id, fileMetadata: source.file_metadata },
        sections: [{ id: "decisions", title: "Revision", data: { reviewHash: source.review_hash, approvedHash: source.approved_hash, approvedAt: source.approved_at ? iso(source.approved_at) : null } }],
        limitations: ["Se omiten el arbol de diseño, assets y propuesta completa.", "Una propuesta aprobada no demuestra compatibilidad con el tema ni modifica Figma o Tiendanube."]
      }
    };
  }

  const source = await one(database,
    "SELECT id, resource, operation, resource_id, status, review_hash, approved_hash, created_at, reviewed_at, approved_at, executed_at FROM tiendanube_change_proposals WHERE id = $1", id);
  const evidenceLevel: EvidenceLevel = source.status === "completed" ? "verified_by_tool" : "code_hypothesis";
  return {
    defaultTitle: "Propuesta de cambio Tiendanube",
    defaultSummary: `${source.operation} de ${source.resource}: ${source.status}.`,
    snapshot: {
      status: String(source.status), observedAt: iso(source.executed_at ?? source.reviewed_at ?? source.created_at), evidenceLevel,
      overview: { resource: source.resource, operation: source.operation, resourceId: source.resource_id },
      sections: [{ id: "decisions", title: "Revision y ejecucion", data: { reviewHash: source.review_hash, approvedHash: source.approved_hash, reviewedAt: iso(source.reviewed_at), approvedAt: source.approved_at ? iso(source.approved_at) : null, executedAt: source.executed_at ? iso(source.executed_at) : null } }],
      limitations: ["Payload y respuesta comercial se omiten.", "Solo el estado completed indica que el adaptador registro una ejecucion; este reporte no vuelve a consultar la tienda."]
    }
  };
}

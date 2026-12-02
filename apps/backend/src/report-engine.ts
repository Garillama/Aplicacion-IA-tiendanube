import { createHash } from "node:crypto";

export const reportSourceKinds = [
  "task", "seo", "quality", "workspace", "orchestration", "figma", "tiendanube-change"
] as const;
export type ReportSourceKind = typeof reportSourceKinds[number];
export type EvidenceLevel = "verified_by_tool" | "code_hypothesis" | "requires_external_verification";

export type ReportSnapshot = {
  status: string;
  observedAt: string;
  evidenceLevel: EvidenceLevel;
  overview: Record<string, unknown>;
  sections: Array<{ id: string; title: string; data: unknown }>;
  limitations: string[];
};

export type ReportDocument = {
  schemaVersion: 1;
  id: string;
  type: ReportSourceKind;
  title: string;
  summary: string;
  generatedAt: string;
  source: { kind: ReportSourceKind; id: string; status: string; observedAt: string };
  overview: Record<string, unknown>;
  sections: Array<{ id: string; title: string; data: unknown }>;
  provenance: Array<{
    sourceKind: ReportSourceKind;
    sourceId: string;
    observedAt: string;
    evidenceLevel: EvidenceLevel;
    sha256: string;
  }>;
  limitations: string[];
};

const bearer = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/giu;

function isSensitiveKey(key: string): boolean {
  const normalized = key.toLowerCase().replace(/[^a-z0-9]/gu, "");
  if (["secret", "password", "authorization", "cookie", "credential", "verifier", "encrypted"]
    .some((part) => normalized.includes(part))) return true;
  return normalized === "token" || /^(?:access|refresh|session|api|oauth)token$/u.test(normalized);
}

function sanitizeString(value: string): string {
  const truncated = value.length > 2_000 ? `${value.slice(0, 2_000)}…` : value;
  const withoutBearer = truncated.replace(bearer, "Bearer [REDACTED]");
  if (!/^https?:\/\//iu.test(withoutBearer)) return withoutBearer;
  try {
    const url = new URL(withoutBearer);
    if (url.username || url.password) return "[REDACTED_URL]";
    const keys = [...new Set([...url.searchParams.keys()])].sort();
    return `${url.origin}${url.pathname}${keys.length ? `?${keys.join("&")}` : ""}`;
  } catch {
    return "[INVALID_URL]";
  }
}

export function redactForReport(value: unknown, depth = 0): unknown {
  if (depth > 12) return "[DEPTH_LIMIT]";
  if (value === null || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string") return sanitizeString(value);
  if (Array.isArray(value)) return value.slice(0, 1_000).map((item) => redactForReport(item, depth + 1));
  if (typeof value !== "object") return String(value);
  const entries = Object.entries(value as Record<string, unknown>)
    .slice(0, 1_000)
    .sort(([left], [right]) => left.localeCompare(right));
  return Object.fromEntries(entries.map(([key, item]) => [
    key,
    isSensitiveKey(key) ? "[REDACTED]" : redactForReport(item, depth + 1)
  ]));
}

export function canonicalJson(value: unknown): string {
  return JSON.stringify(redactForReport(value), null, 2);
}

export function sha256(value: string | Buffer): string {
  return createHash("sha256").update(value).digest("hex");
}

export function createReportDocument(input: {
  id: string;
  type: ReportSourceKind;
  title: string;
  summary: string;
  generatedAt: string;
  sourceId: string;
  snapshot: ReportSnapshot;
}): ReportDocument {
  const snapshot = redactForReport(input.snapshot) as ReportSnapshot;
  const digest = sha256(canonicalJson(snapshot));
  return {
    schemaVersion: 1,
    id: input.id,
    type: input.type,
    title: sanitizeString(input.title).replace(/[\r\n]+/gu, " ").slice(0, 160),
    summary: sanitizeString(input.summary).slice(0, 1_000),
    generatedAt: input.generatedAt,
    source: {
      kind: input.type,
      id: input.sourceId,
      status: snapshot.status,
      observedAt: snapshot.observedAt
    },
    overview: snapshot.overview,
    sections: snapshot.sections,
    provenance: [{
      sourceKind: input.type,
      sourceId: input.sourceId,
      observedAt: snapshot.observedAt,
      evidenceLevel: snapshot.evidenceLevel,
      sha256: digest
    }],
    limitations: snapshot.limitations
  };
}

function markdownText(value: string): string {
  return value.replace(/\\/gu, "\\\\").replace(/</gu, "&lt;").replace(/>/gu, "&gt;").replace(/\|/gu, "\\|");
}

function markdownValue(value: unknown): string {
  if (value === null) return "null";
  if (["string", "number", "boolean"].includes(typeof value)) return markdownText(String(value));
  return `\n\n${canonicalJson(value).split("\n").map((line) => `    ${line}`).join("\n")}`;
}

export function renderReportMarkdown(report: ReportDocument): string {
  const lines = [
    `# ${markdownText(report.title.replace(/^#+\s*/u, ""))}`,
    "",
    markdownText(report.summary),
    "",
    `- Tipo: ${report.type}`,
    `- Fuente: ${report.source.kind} / ${report.source.id}`,
    `- Estado observado: ${report.source.status}`,
    `- Generado: ${report.generatedAt}`,
    `- Evidencia observada: ${report.source.observedAt}`,
    "",
    "## Resumen",
    ""
  ];
  for (const [key, value] of Object.entries(report.overview)) lines.push(`- ${key}: ${markdownValue(value)}`);
  for (const section of report.sections) {
    lines.push("", `## ${markdownText(section.title)}`, "", markdownValue(section.data));
  }
  lines.push("", "## Procedencia", "", `- SHA-256: ${report.provenance[0]!.sha256}`,
    `- Nivel: ${report.provenance[0]!.evidenceLevel}`);
  if (report.limitations.length) {
    lines.push("", "## Limitaciones", "", ...report.limitations.map((item) => `- ${markdownText(item)}`));
  }
  return `${lines.join("\n")}\n`;
}

function escapeHtml(value: string): string {
  return value.replace(/&/gu, "&amp;").replace(/</gu, "&lt;").replace(/>/gu, "&gt;")
    .replace(/"/gu, "&quot;").replace(/'/gu, "&#39;");
}

function htmlData(value: unknown): string {
  if (value === null || ["string", "number", "boolean"].includes(typeof value)) {
    return `<p>${escapeHtml(String(value))}</p>`;
  }
  return `<pre>${escapeHtml(canonicalJson(value))}</pre>`;
}

export function renderReportHtml(report: ReportDocument): string {
  const overview = Object.entries(report.overview)
    .map(([key, value]) => `<dt>${escapeHtml(key)}</dt><dd>${htmlData(value)}</dd>`).join("");
  const sections = report.sections.map((section) =>
    `<section><h2>${escapeHtml(section.title)}</h2>${htmlData(section.data)}</section>`).join("");
  const limitations = report.limitations.map((item) => `<li>${escapeHtml(item)}</li>`).join("");
  return `<!doctype html>\n<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${escapeHtml(report.title)}</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:960px;margin:auto;padding:2rem;color:#172033}h1,h2{line-height:1.2}dl{display:grid;grid-template-columns:minmax(10rem,auto) 1fr;gap:.5rem 1rem}dt{font-weight:700}dd{margin:0}pre{overflow:auto;padding:1rem;background:#f3f5f8;border-radius:.5rem}small{color:#526070}</style></head><body><main><h1>${escapeHtml(report.title)}</h1><p>${escapeHtml(report.summary)}</p><small>Fuente ${escapeHtml(report.source.kind)} / ${escapeHtml(report.source.id)} · generado ${escapeHtml(report.generatedAt)}</small><section><h2>Resumen</h2><dl>${overview}</dl></section>${sections}<section><h2>Procedencia</h2><p>SHA-256: <code>${report.provenance[0]!.sha256}</code></p><p>Nivel: ${escapeHtml(report.provenance[0]!.evidenceLevel)}</p></section>${limitations ? `<section><h2>Limitaciones</h2><ul>${limitations}</ul></section>` : ""}</main></body></html>\n`;
}

export function renderReportArtifacts(report: ReportDocument) {
  return {
    json: `${canonicalJson(report)}\n`,
    markdown: renderReportMarkdown(report),
    html: renderReportHtml(report)
  } as const;
}

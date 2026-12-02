import { createHash } from "node:crypto";

export type EvidenceLevel = "verified_by_tool" | "code_hypothesis" | "requires_external_verification";
export type Rating = "good" | "needs-improvement" | "poor" | "not_measured";
export type MetricName = "ttfb" | "fcp" | "lcp" | "inp" | "tbt" | "cls" | "speed-index";

export type QualityProfile = {
  device: "mobile" | "desktop";
  viewportWidth: number;
  viewportHeight: number;
  networkProfile: string;
  cacheMode: "cold" | "warm";
  source: "crux" | "lighthouse" | "devtools" | "axe" | "manual" | "synthetic";
  runs: number;
};

export type MetricInput = {
  name: MetricName;
  value: number;
  scope: "field" | "lab";
  percentile?: number;
};

export type NetworkRequestInput = {
  url: string;
  initiatorUrl?: string;
  method: string;
  resourceType: "document" | "script" | "stylesheet" | "image" | "font" | "media" | "fetch" | "xhr" | "other";
  startMs: number;
  endMs: number;
  encodedBytes: number;
  status: number;
  fromCache?: boolean;
  redirectHops?: number;
  renderBlockingMs?: number;
  element?: {
    renderedWidth?: number;
    naturalWidth?: number;
    loading?: "lazy" | "eager" | "auto";
    fetchPriority?: "high" | "low" | "auto";
    isLcp?: boolean;
  };
};

export type AccessibilityIssueInput = {
  ruleId: string;
  impact: "critical" | "serious" | "moderate" | "minor";
  wcagTags: string[];
  nodeCount: number;
};

export type ManualAccessibilityCheck = {
  check: "keyboard" | "focus" | "zoom-200" | "reflow-320" | "target-size-24" | "reduced-motion";
  status: "passed" | "failed" | "pending";
  note?: string;
};

export type ResponsiveViewportInput = {
  width: number;
  height: number;
  scrollWidth: number;
  bidirectionalException?: boolean;
  missingAccessibleNames?: number;
};

export type Finding = {
  id: string;
  category: "performance" | "network" | "accessibility" | "responsive";
  severity: "critical" | "high" | "medium" | "low";
  evidenceLevel: EvidenceLevel;
  message: string;
  impact: Record<string, number | string | boolean>;
};

const thresholds: Record<MetricName, [number, number]> = {
  ttfb: [800, 1800], fcp: [1800, 3000], lcp: [2500, 4000], inp: [200, 500],
  tbt: [200, 600], cls: [0.1, 0.25], "speed-index": [3400, 5800]
};

export function rateMetric(name: MetricName, value: number): Rating {
  const [good, poor] = thresholds[name];
  return value <= good ? "good" : value > poor ? "poor" : "needs-improvement";
}

function hash(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

function parsedHttpUrl(raw: string): URL {
  const url = new URL(raw);
  if (!/^https?:$/u.test(url.protocol) || url.username || url.password) throw new Error("unsafe_evidence_url");
  url.hash = "";
  url.searchParams.sort();
  return url;
}

export function sanitizeEvidenceUrl(raw: string) {
  const url = parsedHttpUrl(raw);
  const queryKeys = [...new Set([...url.searchParams.keys()])].sort();
  const displayUrl = `${url.origin}${url.pathname}${queryKeys.length ? `?${queryKeys.join("&")}` : ""}`;
  return { displayUrl, origin: url.origin, path: url.pathname, queryKeys, fingerprint: hash(url.toString()) };
}

function metricEvidence(metrics: MetricInput[]) {
  const seen = new Set<string>();
  return metrics.map((metric) => {
    if (!Number.isFinite(metric.value) || metric.value < 0) throw new Error("invalid_metric_value");
    if (metric.name === "inp" && metric.scope !== "field") throw new Error("inp_requires_field_evidence");
    if (metric.name === "tbt" && metric.scope !== "lab") throw new Error("tbt_requires_lab_evidence");
    const key = `${metric.name}:${metric.scope}`;
    if (seen.has(key)) throw new Error("duplicate_metric");
    seen.add(key);
    return {
      name: metric.name,
      value: metric.value,
      unit: metric.name === "cls" ? "score" : "ms",
      scope: metric.scope,
      rating: rateMetric(metric.name, metric.value),
      percentile: metric.percentile ?? null,
      coreWebVital: metric.scope === "field" && ["lcp", "inp", "cls"].includes(metric.name),
      evidenceLevel: "verified_by_tool" as const
    };
  });
}

function severityForBytes(bytes: number): Finding["severity"] {
  return bytes > 500_000 ? "high" : bytes > 150_000 ? "medium" : "low";
}

function networkEvidence(targetOrigin: string, requests: NetworkRequestInput[], findings: Finding[]) {
  const sanitized = requests.map((request, index) => {
    if (!Number.isFinite(request.startMs) || !Number.isFinite(request.endMs) || request.endMs < request.startMs ||
      !Number.isInteger(request.encodedBytes) || request.encodedBytes < 0) throw new Error("invalid_network_request");
    const url = sanitizeEvidenceUrl(request.url);
    const initiator = request.initiatorUrl ? sanitizeEvidenceUrl(request.initiatorUrl) : null;
    const durationMs = request.endMs - request.startMs;
    return {
      index, url: url.displayUrl, fingerprint: url.fingerprint, origin: url.origin,
      initiatorFingerprint: initiator?.fingerprint ?? null,
      method: request.method.toUpperCase().slice(0, 10), resourceType: request.resourceType,
      startMs: request.startMs, endMs: request.endMs, durationMs, encodedBytes: request.encodedBytes,
      status: request.status, fromCache: request.fromCache === true,
      redirectHops: request.redirectHops ?? 0, renderBlockingMs: request.renderBlockingMs ?? 0,
      thirdParty: url.origin !== targetOrigin, element: request.element ?? null
    };
  });
  const duplicates = new Map<string, typeof sanitized>();
  for (const item of sanitized) duplicates.set(item.fingerprint, [...(duplicates.get(item.fingerprint) ?? []), item]);
  const duplicateGroups = [...duplicates.values()].filter((group) => group.length > 1).map((group) => ({
    url: group[0]!.url,
    fingerprint: group[0]!.fingerprint,
    count: group.length,
    avoidableBytes: group.slice(1).reduce((total, item) => total + (item.fromCache ? 0 : item.encodedBytes), 0)
  }));
  for (const group of duplicateGroups) findings.push({
    id: `duplicate-request:${group.fingerprint.slice(0, 12)}`, category: "network",
    severity: severityForBytes(group.avoidableBytes), evidenceLevel: "verified_by_tool",
    message: "Solicitud repetida en la misma captura.", impact: { count: group.count, avoidableBytes: group.avoidableBytes }
  });
  const typeSummary = Object.values(sanitized.reduce<Record<string, { type: string; count: number; bytes: number }>>((all, item) => {
    const current = all[item.resourceType] ?? { type: item.resourceType, count: 0, bytes: 0 };
    current.count += 1; current.bytes += item.encodedBytes; all[item.resourceType] = current; return all;
  }, {})).sort((a, b) => b.bytes - a.bytes);
  for (const item of sanitized) {
    const limits: Partial<Record<NetworkRequestInput["resourceType"], number>> = {
      script: 200_000, stylesheet: 100_000, font: 100_000, image: 250_000
    };
    const limit = limits[item.resourceType];
    if (limit && item.encodedBytes > limit) findings.push({
      id: `large-${item.resourceType}:${item.fingerprint.slice(0, 12)}`, category: "performance",
      severity: severityForBytes(item.encodedBytes), evidenceLevel: "verified_by_tool",
      message: `Recurso ${item.resourceType} grande observado.`, impact: { encodedBytes: item.encodedBytes, url: item.url }
    });
    if (item.renderBlockingMs > 0) findings.push({
      id: `render-blocking:${item.fingerprint.slice(0, 12)}`, category: "performance", severity: "medium",
      evidenceLevel: "verified_by_tool", message: "Recurso bloqueante con impacto medido.",
      impact: { renderBlockingMs: item.renderBlockingMs, url: item.url }
    });
    if (item.resourceType === "image" && item.element) {
      const { renderedWidth, naturalWidth, loading, isLcp } = item.element;
      if (renderedWidth && naturalWidth && naturalWidth > renderedWidth * 2) findings.push({
        id: `oversized-image:${item.fingerprint.slice(0, 12)}`, category: "performance", severity: "medium",
        evidenceLevel: "verified_by_tool", message: "Imagen descargada con ancho muy superior al renderizado.",
        impact: { renderedWidth, naturalWidth, ratio: Number((naturalWidth / renderedWidth).toFixed(2)), url: item.url }
      });
      if (isLcp && loading === "lazy") findings.push({
        id: `lazy-lcp:${item.fingerprint.slice(0, 12)}`, category: "performance", severity: "high",
        evidenceLevel: "verified_by_tool", message: "El recurso LCP observado usa lazy loading.", impact: { url: item.url }
      });
    }
  }
  const byFingerprint = new Map(sanitized.map((item) => [item.fingerprint, item]));
  const chainDepth = (item: typeof sanitized[number], visited = new Set<string>()): number => {
    if (!item.initiatorFingerprint || visited.has(item.fingerprint)) return 1;
    visited.add(item.fingerprint);
    const parent = byFingerprint.get(item.initiatorFingerprint);
    return parent ? 1 + chainDepth(parent, visited) : 1;
  };
  const maxChainDepth = sanitized.reduce((max, item) => Math.max(max, chainDepth(item)), 0);
  const totalBytes = sanitized.reduce((total, item) => total + item.encodedBytes, 0);
  const thirdParty = sanitized.filter((item) => item.thirdParty);
  return {
    requestCount: sanitized.length,
    totalBytes,
    transferredBytes: sanitized.filter((item) => !item.fromCache).reduce((total, item) => total + item.encodedBytes, 0),
    thirdParty: { count: thirdParty.length, bytes: thirdParty.reduce((total, item) => total + item.encodedBytes, 0) },
    redirects: sanitized.reduce((total, item) => total + item.redirectHops, 0),
    maxChainDepth,
    duplicateGroups,
    typeSummary,
    requests: sanitized
  };
}

function accessibilityEvidence(issues: AccessibilityIssueInput[], manual: ManualAccessibilityCheck[], findings: Finding[]) {
  for (const issue of issues) findings.push({
    id: `a11y:${issue.ruleId}`, category: "accessibility",
    severity: issue.impact === "critical" ? "critical" : issue.impact === "serious" ? "high" : issue.impact === "moderate" ? "medium" : "low",
    evidenceLevel: "verified_by_tool", message: "Regla automatizada de accesibilidad incumplida.",
    impact: { ruleId: issue.ruleId, nodeCount: issue.nodeCount, wcagTags: issue.wcagTags.join(",") }
  });
  for (const check of manual) {
    if (check.status === "failed") findings.push({
      id: `a11y-manual:${check.check}`, category: "accessibility", severity: "high",
      evidenceLevel: "verified_by_tool", message: "Comprobacion manual de accesibilidad fallida.", impact: { check: check.check }
    });
    if (check.status === "pending") findings.push({
      id: `a11y-pending:${check.check}`, category: "accessibility", severity: "low",
      evidenceLevel: "requires_external_verification", message: "Comprobacion manual pendiente.", impact: { check: check.check }
    });
  }
  return {
    automatedIssueCount: issues.reduce((total, issue) => total + issue.nodeCount, 0),
    rulesFailed: issues.length,
    manual,
    certification: "not_a_wcag_conformance_certification"
  };
}

function responsiveEvidence(viewports: ResponsiveViewportInput[], findings: Finding[]) {
  const results = viewports.map((viewport) => {
    const overflowPx = Math.max(0, viewport.scrollWidth - viewport.width);
    const failed = overflowPx > 1 && viewport.bidirectionalException !== true;
    if (failed) findings.push({
      id: `responsive-overflow:${viewport.width}x${viewport.height}`, category: "responsive", severity: "high",
      evidenceLevel: "verified_by_tool", message: "Overflow horizontal observado sin excepcion declarada.",
      impact: { viewportWidth: viewport.width, scrollWidth: viewport.scrollWidth, overflowPx }
    });
    if ((viewport.missingAccessibleNames ?? 0) > 0) findings.push({
      id: `responsive-names:${viewport.width}x${viewport.height}`, category: "accessibility", severity: "high",
      evidenceLevel: "verified_by_tool", message: "Controles sin nombre accesible observados en viewport.",
      impact: { count: viewport.missingAccessibleNames ?? 0, viewportWidth: viewport.width }
    });
    return { ...viewport, overflowPx, status: failed ? "failed" : "passed_or_excepted" };
  });
  return { viewports: results, testedWidths: results.map((item) => item.width), requiresManualZoomAndInteraction: true };
}

export function analyzeQualityEvidence(input: {
  targetUrl: string;
  profile: QualityProfile;
  metrics: MetricInput[];
  requests: NetworkRequestInput[];
  accessibilityIssues: AccessibilityIssueInput[];
  manualAccessibility: ManualAccessibilityCheck[];
  viewports: ResponsiveViewportInput[];
  observedAt: string;
}) {
  const target = sanitizeEvidenceUrl(input.targetUrl);
  const findings: Finding[] = [];
  const metrics = metricEvidence(input.metrics);
  for (const metric of metrics.filter((item) => item.rating === "poor")) findings.push({
    id: `poor-metric:${metric.name}:${metric.scope}`, category: "performance", severity: "high",
    evidenceLevel: "verified_by_tool", message: "Metrica en rango poor.", impact: { name: metric.name, value: metric.value, unit: metric.unit, scope: metric.scope }
  });
  const network = networkEvidence(target.origin, input.requests, findings);
  const accessibility = accessibilityEvidence(input.accessibilityIssues, input.manualAccessibility, findings);
  const responsive = responsiveEvidence(input.viewports, findings);
  findings.sort((a, b) => ["critical", "high", "medium", "low"].indexOf(a.severity) - ["critical", "high", "medium", "low"].indexOf(b.severity) || a.id.localeCompare(b.id));
  return {
    target,
    profile: input.profile,
    metrics,
    network,
    accessibility,
    responsive,
    findings,
    evidenceSummary: {
      observedAt: input.observedAt,
      fieldMetrics: metrics.filter((item) => item.scope === "field").length,
      labMetrics: metrics.filter((item) => item.scope === "lab").length,
      rawEvidencePersisted: false,
      causalityProven: false
    }
  };
}

function profileKey(targetFingerprint: string, profile: QualityProfile) {
  return JSON.stringify({ targetFingerprint, ...profile });
}

export function compareQualityAudits(before: ReturnType<typeof analyzeQualityEvidence>, after: ReturnType<typeof analyzeQualityEvidence>) {
  if (profileKey(before.target.fingerprint, before.profile) !== profileKey(after.target.fingerprint, after.profile)) {
    throw new Error("quality_profiles_incompatible");
  }
  const beforeMetrics = new Map(before.metrics.map((metric) => [`${metric.name}:${metric.scope}`, metric]));
  const metricDeltas = after.metrics.flatMap((metric) => {
    const previous = beforeMetrics.get(`${metric.name}:${metric.scope}`);
    if (!previous) return [];
    const delta = metric.value - previous.value;
    return [{ name: metric.name, scope: metric.scope, before: previous.value, after: metric.value, delta,
      direction: delta < 0 ? "improved" : delta > 0 ? "regressed" : "unchanged" }];
  });
  return {
    status: "comparable" as const,
    metricDeltas,
    networkDeltas: {
      requests: after.network.requestCount - before.network.requestCount,
      totalBytes: after.network.totalBytes - before.network.totalBytes,
      transferredBytes: after.network.transferredBytes - before.network.transferredBytes,
      duplicateGroups: after.network.duplicateGroups.length - before.network.duplicateGroups.length
    },
    findingDeltas: {
      total: after.findings.length - before.findings.length,
      highOrCritical: after.findings.filter((finding) => ["critical", "high"].includes(finding.severity)).length -
        before.findings.filter((finding) => ["critical", "high"].includes(finding.severity)).length
    },
    interpretation: "measured_delta_under_matching_profile_not_proof_of_causality",
    inpFromTbt: false
  };
}

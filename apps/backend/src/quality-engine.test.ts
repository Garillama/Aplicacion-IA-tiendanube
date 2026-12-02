import { describe, expect, it } from "vitest";
import {
  analyzeQualityEvidence, compareQualityAudits, rateMetric, sanitizeEvidenceUrl,
  type QualityProfile
} from "./quality-engine.js";

const profile: QualityProfile = {
  device: "mobile", viewportWidth: 390, viewportHeight: 844,
  networkProfile: "slow-4g", cacheMode: "cold", source: "synthetic", runs: 3
};

function sample(overrides: Record<string, unknown> = {}) {
  return analyzeQualityEvidence({
    targetUrl: "https://shop.example/products/demo?utm_source=private#top",
    profile,
    metrics: [
      { name: "lcp", value: 4_500, scope: "lab" },
      { name: "tbt", value: 650, scope: "lab" },
      { name: "inp", value: 180, scope: "field", percentile: 75 },
      { name: "cls", value: 0.05, scope: "field", percentile: 75 }
    ],
    requests: [
      { url: "https://shop.example/app.js?v=secret", method: "GET", resourceType: "script", startMs: 0, endMs: 200, encodedBytes: 300_000, status: 200 },
      { url: "https://shop.example/app.js?v=secret", initiatorUrl: "https://shop.example/products/demo", method: "GET", resourceType: "script", startMs: 210, endMs: 300, encodedBytes: 300_000, status: 200 },
      { url: "https://cdn.example/hero.jpg?token=hidden", method: "GET", resourceType: "image", startMs: 30, endMs: 350, encodedBytes: 600_000, status: 200,
        element: { renderedWidth: 390, naturalWidth: 1600, loading: "lazy", isLcp: true } }
    ],
    accessibilityIssues: [{ ruleId: "button-name", impact: "serious", wcagTags: ["wcag412"], nodeCount: 2 }],
    manualAccessibility: [{ check: "keyboard", status: "pending" }, { check: "reflow-320", status: "failed" }],
    viewports: [{ width: 390, height: 844, scrollWidth: 430, missingAccessibleNames: 1 }],
    observedAt: "2026-12-02T00:00:00Z",
    ...overrides
  });
}

describe("quality-engine", () => {
  it("aplica umbrales sin confundir campo y laboratorio", () => {
    expect(rateMetric("lcp", 2_500)).toBe("good");
    expect(rateMetric("lcp", 4_001)).toBe("poor");
    expect(rateMetric("cls", 0.2)).toBe("needs-improvement");
    expect(() => sample({ metrics: [{ name: "inp", value: 100, scope: "lab" }] })).toThrow("inp_requires_field_evidence");
    expect(() => sample({ metrics: [{ name: "tbt", value: 100, scope: "field" }] })).toThrow("tbt_requires_lab_evidence");
  });

  it("sanea URL sin persistir valores de query y conserva huella estable", () => {
    const result = sanitizeEvidenceUrl("https://shop.example/x?token=secret&utm_source=mail#fragment");
    expect(result.displayUrl).toBe("https://shop.example/x?token&utm_source");
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(result.fingerprint).toMatch(/^[0-9a-f]{64}$/u);
    expect(() => sanitizeEvidenceUrl("https://user:pass@shop.example/x")).toThrow("unsafe_evidence_url");
  });

  it("detecta duplicados, bytes, terceros y recursos con evidencia", () => {
    const result = sample();
    expect(result.network).toMatchObject({ requestCount: 3, totalBytes: 1_200_000 });
    expect(result.network.duplicateGroups[0]).toMatchObject({ count: 2, avoidableBytes: 300_000 });
    expect(result.network.thirdParty).toMatchObject({ count: 1, bytes: 600_000 });
    expect(result.findings.map((finding) => finding.id)).toEqual(expect.arrayContaining([
      expect.stringMatching(/^duplicate-request:/u), expect.stringMatching(/^lazy-lcp:/u),
      expect.stringMatching(/^oversized-image:/u), "poor-metric:lcp:lab"
    ]));
    expect(JSON.stringify(result.network)).not.toContain("hidden");
  });

  it("separa accesibilidad automatizada, manual y certificacion", () => {
    const result = sample();
    expect(result.accessibility.certification).toBe("not_a_wcag_conformance_certification");
    expect(result.accessibility.automatedIssueCount).toBe(2);
    expect(result.findings).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: "a11y:button-name", evidenceLevel: "verified_by_tool" }),
      expect.objectContaining({ id: "a11y-pending:keyboard", evidenceLevel: "requires_external_verification" })
    ]));
  });

  it("detecta overflow y respeta excepcion bidimensional", () => {
    expect(sample().findings.some((finding) => finding.id.startsWith("responsive-overflow"))).toBe(true);
    const excepted = sample({ viewports: [{ width: 320, height: 640, scrollWidth: 500, bidirectionalException: true }] });
    expect(excepted.findings.some((finding) => finding.id.startsWith("responsive-overflow"))).toBe(false);
  });

  it("compara perfiles identicos sin derivar INP desde TBT", () => {
    const before = sample();
    const after = sample({
      metrics: [
        { name: "lcp", value: 3_000, scope: "lab" }, { name: "tbt", value: 300, scope: "lab" },
        { name: "inp", value: 180, scope: "field", percentile: 75 }, { name: "cls", value: 0.05, scope: "field", percentile: 75 }
      ],
      requests: []
    });
    const comparison = compareQualityAudits(before, after);
    expect(comparison.metricDeltas.find((metric) => metric.name === "lcp")).toMatchObject({ delta: -1_500, direction: "improved" });
    expect(comparison.inpFromTbt).toBe(false);
    expect(comparison.interpretation).toContain("not_proof_of_causality");
  });

  it("rechaza comparaciones con perfil distinto", () => {
    const after = sample({ profile: { ...profile, cacheMode: "warm" } });
    expect(() => compareQualityAudits(sample(), after)).toThrow("quality_profiles_incompatible");
  });
});

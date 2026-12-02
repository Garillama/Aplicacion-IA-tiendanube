import { describe, expect, it } from "vitest";
import {
  canonicalJson, createReportDocument, redactForReport, renderReportArtifacts
} from "./report-engine.js";

const snapshot = {
  status: "completed",
  observedAt: "2026-12-02T00:00:00.000Z",
  evidenceLevel: "verified_by_tool" as const,
  overview: {
    target: "https://shop.example/products/demo?token=private&utm_source=mail",
    accessToken: "top-secret",
    authorization: "Bearer abcdefghijklmnop",
    tokenBudget: { input: 1_000, output: 500 }
  },
  sections: [{ id: "metrics", title: "Metricas <script>alert(1)</script>", data: { lcp: 2_500 } }],
  limitations: ["No prueba causalidad."]
};

describe("report-engine", () => {
  it("redacta claves sensibles, bearer y valores de query", () => {
    const redacted = redactForReport(snapshot);
    const serialized = JSON.stringify(redacted);
    expect(serialized).not.toContain("top-secret");
    expect(serialized).not.toContain("abcdefghijklmnop");
    expect(serialized).not.toContain("private");
    expect(serialized).toContain("?token&utm_source");
    expect(serialized).toContain("tokenBudget");
  });

  it("genera procedencia estable sobre el snapshot", () => {
    const first = createReportDocument({
      id: "1bba734e-184d-4e85-a46f-376cd080c866", type: "quality", title: "Calidad",
      summary: "Resumen", generatedAt: "2026-12-02T01:00:00.000Z", sourceId: "466ea180-5790-4280-81b1-d38fbe0814ab", snapshot
    });
    const second = createReportDocument({
      id: "41a4f40f-f4c4-4e2a-97ac-98ee7141c4aa", type: "quality", title: "Otro",
      summary: "Otro", generatedAt: "2026-12-03T01:00:00.000Z", sourceId: "466ea180-5790-4280-81b1-d38fbe0814ab", snapshot
    });
    expect(first.provenance[0]!.sha256).toBe(second.provenance[0]!.sha256);
    expect(first.provenance[0]!.sha256).toMatch(/^[0-9a-f]{64}$/u);
  });

  it("renderiza formatos equivalentes y HTML sin contenido activo", () => {
    const report = createReportDocument({
      id: "1bba734e-184d-4e85-a46f-376cd080c866", type: "quality", title: "Calidad <demo>",
      summary: "Resumen", generatedAt: "2026-12-02T01:00:00.000Z", sourceId: "466ea180-5790-4280-81b1-d38fbe0814ab", snapshot
    });
    const rendered = renderReportArtifacts(report);
    expect(JSON.parse(rendered.json)).toMatchObject({ id: report.id, type: "quality" });
    expect(rendered.markdown).toContain(report.provenance[0]!.sha256);
    expect(rendered.markdown).not.toContain("<script>");
    expect(rendered.markdown).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
    expect(rendered.html).toContain("Content-Security-Policy");
    expect(rendered.html).not.toContain("<script>");
    expect(rendered.html).toContain("&lt;script&gt;alert(1)&lt;/script&gt;");
  });

  it("ordena objetos para producir JSON canonico", () => {
    expect(canonicalJson({ z: 1, a: { y: 2, b: 3 } })).toBe('{\n  "a": {\n    "b": 3,\n    "y": 2\n  },\n  "z": 1\n}');
  });
});

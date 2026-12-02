import { describe, expect, it } from "vitest";
import { analyzeSeoUrl, applyGoogleInspection, auditSeoHtml, normalizeSeoUrl, parseSitemap } from "./seo-engine.js";

const baseUrl = "https://shop.example/";

describe("seo-engine", () => {
  it("normaliza URL local y rechaza host/credenciales externos", () => {
    expect(normalizeSeoUrl("/products/demo?utm_source=x&a=1#top", baseUrl))
      .toBe("https://shop.example/products/demo?a=1&utm_source=x");
    expect(() => normalizeSeoUrl("https://evil.example/x", baseUrl)).toThrow("external_url");
    expect(() => normalizeSeoUrl("https://user:pass@shop.example/x", baseUrl)).toThrow("unsafe_url");
  });

  it("parsea sitemap seguro, deduplica y bloquea DTD/hosts ajenos", () => {
    const xml = `<?xml version="1.0"?><urlset>
      <url><loc>https://shop.example/products/a</loc></url>
      <url><loc>https://shop.example/products/a</loc></url>
      <url><loc>https://shop.example/categories/b?x=1&amp;y=2</loc></url>
    </urlset>`;
    expect(parseSitemap(xml, `${baseUrl}sitemap.xml`)).toEqual([
      "https://shop.example/products/a",
      "https://shop.example/categories/b?x=1&y=2"
    ]);
    expect(() => parseSitemap('<!DOCTYPE x [<!ENTITY e "x">]><urlset/>', `${baseUrl}sitemap.xml`))
      .toThrow("sitemap_unsafe_xml");
    expect(() => parseSitemap("<urlset><url><loc>https://evil.example/x</loc></url></urlset>", `${baseUrl}sitemap.xml`))
      .toThrow("sitemap_external_url");
  });

  it("extrae metadata, headings y tipos Schema sin ejecutar HTML", () => {
    const evidence = auditSeoHtml(`
      <html><head><title>Producto demo</title>
      <meta name="description" content="Descripcion real">
      <link rel="canonical" href="https://shop.example/products/demo">
      <script type="application/ld+json">{"@type":"Product","name":"Demo"}</script>
      </head><body><main><h1>Producto demo</h1><h2>Detalles</h2></main></body></html>
    `);
    expect(evidence).toMatchObject({
      title: "Producto demo",
      description: "Descripcion real",
      canonicalCount: 1,
      schemaTypes: ["Product"]
    });
    expect(evidence.headings).toEqual([{ level: 1, text: "Producto demo" }, { level: 2, text: "Detalles" }]);
  });

  it("clasifica busquedas/filtros sin confundir recomendacion con indexacion Google", () => {
    const search = analyzeSeoUrl({ url: "/search?q=zapatos", baseUrl });
    expect(search).toMatchObject({ pageType: "search", recommendation: "no_indexar" });
    expect(search.reasons).toContain("search_console_verification_pending");
    const filter = analyzeSeoUrl({ url: "/categories/calzado?color=rojo", baseUrl });
    expect(filter).toMatchObject({ pageType: "filter", recommendation: "no_indexar" });
  });

  it("recomienda corregir señales técnicas verificadas", () => {
    const result = analyzeSeoUrl({
      url: "/products/demo",
      baseUrl,
      status: 200,
      html: `<html><head><link rel="canonical" href="${baseUrl}products/demo"></head><body><main></main></body></html>`
    });
    expect(result.recommendation).toBe("corregir");
    expect(result.reasons).toEqual(expect.arrayContaining(["missing_title", "missing_h1"]));
  });

  it("solo incorpora estado Google cuando existe inspeccion fechable", () => {
    const result = analyzeSeoUrl({
      url: "/products/demo",
      baseUrl,
      googleInspection: {
        verdict: "PASS",
        coverageState: "Indexed, submitted in sitemap",
        googleCanonical: "https://shop.example/products/demo",
        userCanonical: "https://shop.example/products/demo",
        lastCrawlTime: "2026-11-01T00:00:00Z"
      }
    });
    expect(result.reasons).toContain("google_indexed_pass");
    expect(result.evidence.googleInspection).toBeTruthy();
  });

  it("reclasifica un registro existente con evidencia de URL Inspection", () => {
    const result = applyGoogleInspection({
      recommendation: "revisar",
      reasons: ["search_console_verification_pending"],
      evidence: { sources: ["sitemap"] }
    }, { verdict: "FAIL", coverageState: "Crawled - currently not indexed" });
    expect(result).toMatchObject({ recommendation: "corregir", certainty: "verified_by_tool" });
    expect(result.reasons).toContain("google_index_status_problem");
    expect(result.reasons).not.toContain("search_console_verification_pending");
  });
});

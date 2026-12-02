import { createHash } from "node:crypto";

export type SeoRecommendation = "indexar" | "no_indexar" | "corregir" | "revisar";
export type SeoCertainty = "verified_by_tool" | "code_hypothesis" | "requires_external_verification";
export type SeoPageType = "home" | "product" | "category" | "page" | "search" | "filter" | "pagination" | "variant" | "unknown";

export type SeoHtmlEvidence = {
  title: string | null;
  description: string | null;
  canonical: string | null;
  canonicalCount: number;
  robots: string[];
  headings: Array<{ level: number; text: string }>;
  schemaTypes: string[];
  schemaErrors: string[];
  textHash: string | null;
};

export type SeoUrlInput = {
  url: string;
  baseUrl: string;
  sources?: string[];
  status?: number;
  html?: string;
  xRobotsTag?: string;
  googleInspection?: {
    verdict?: string;
    coverageState?: string;
    indexingState?: string;
    pageFetchState?: string;
    googleCanonical?: string;
    userCanonical?: string;
    lastCrawlTime?: string;
  };
};

export type SeoUrlAnalysis = {
  url: string;
  pageType: SeoPageType;
  recommendation: SeoRecommendation;
  certainty: SeoCertainty;
  reasons: string[];
  evidence: Record<string, unknown>;
  metadata: SeoHtmlEvidence;
};

export type GoogleInspectionEvidence = NonNullable<SeoUrlInput["googleInspection"]>;

export function applyGoogleInspection(
  current: Pick<SeoUrlAnalysis, "recommendation" | "reasons" | "evidence">,
  inspection: GoogleInspectionEvidence
): Pick<SeoUrlAnalysis, "recommendation" | "certainty" | "reasons" | "evidence"> {
  let recommendation = current.recommendation;
  const reasons = current.reasons.filter((reason) => reason !== "search_console_verification_pending");
  if (inspection.verdict === "PASS") reasons.push("google_indexed_pass");
  if (["FAIL", "NEUTRAL"].includes(inspection.verdict ?? "") && ["indexar", "revisar"].includes(recommendation)) {
    recommendation = "corregir";
    reasons.push("google_index_status_problem");
  }
  if (inspection.googleCanonical && inspection.userCanonical && inspection.googleCanonical !== inspection.userCanonical) {
    recommendation = "corregir";
    reasons.push("google_canonical_mismatch");
  }
  return {
    recommendation,
    certainty: "verified_by_tool",
    reasons: [...new Set(reasons)],
    evidence: { ...current.evidence, googleInspection: inspection, observedAt: new Date().toISOString() }
  };
}

const trackingParams = /^(?:utm_[a-z]+|gclid|fbclid|msclkid|ref|source)$/iu;
const searchParams = /^(?:q|query|search|s)$/iu;
const filterParams = /^(?:filter(?:\.|_)|color|colour|size|talla|price|min_price|max_price|sort|sort_by|order)/iu;

export function normalizeSeoUrl(rawUrl: string, baseUrl: string): string {
  const base = new URL(baseUrl);
  const url = new URL(rawUrl, base);
  if (!/^https?:$/u.test(url.protocol) || url.username || url.password) throw new Error("unsafe_url");
  if (url.origin !== base.origin) throw new Error("external_url");
  url.hash = "";
  url.hostname = url.hostname.toLowerCase();
  url.searchParams.sort();
  return url.toString();
}

function plainText(value: string): string {
  return value.replace(/<[^>]*>/gu, " ").replace(/\s+/gu, " ").trim();
}

function firstTagContent(html: string, tag: string): string | null {
  const match = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "iu").exec(html);
  return match ? plainText(match[1] ?? "") : null;
}

function attribute(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "iu").exec(tag);
  return match?.[1] ?? match?.[2] ?? null;
}

export function auditSeoHtml(html: string): SeoHtmlEvidence {
  const limited = html.slice(0, 2_000_000);
  const canonicalTags = [...limited.matchAll(/<link\b[^>]*>/giu)]
    .filter((match) => /(?:^|\s)canonical(?:\s|$)/iu.test(attribute(match[0], "rel") ?? ""));
  const metaTags = [...limited.matchAll(/<meta\b[^>]*>/giu)];
  const description = metaTags.find((match) => (attribute(match[0], "name") ?? "").toLowerCase() === "description");
  const robots = metaTags
    .filter((match) => ["robots", "googlebot"].includes((attribute(match[0], "name") ?? "").toLowerCase()))
    .map((match) => attribute(match[0], "content") ?? "")
    .filter(Boolean);
  const headings = [...limited.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/giu)]
    .map((match) => ({ level: Number(match[1]), text: plainText(match[2] ?? "") }));
  const schemaTypes = new Set<string>();
  const schemaErrors: string[] = [];
  for (const match of limited.matchAll(/<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/giu)) {
    try {
      const value = JSON.parse(match[1] ?? "null") as unknown;
      const visit = (item: unknown) => {
        if (Array.isArray(item)) return item.forEach(visit);
        if (!item || typeof item !== "object") return;
        const record = item as Record<string, unknown>;
        const types = Array.isArray(record["@type"]) ? record["@type"] : [record["@type"]];
        for (const type of types) if (typeof type === "string") schemaTypes.add(type);
        if (Array.isArray(record["@graph"])) record["@graph"].forEach(visit);
      };
      visit(value);
    } catch {
      schemaErrors.push("json_ld_invalid");
    }
  }
  const main = /<main\b[^>]*>([\s\S]*?)<\/main>/iu.exec(limited)?.[1];
  const mainText = main ? plainText(main) : "";
  return {
    title: firstTagContent(limited, "title"),
    description: description ? attribute(description[0], "content") : null,
    canonical: canonicalTags[0] ? attribute(canonicalTags[0][0], "href") : null,
    canonicalCount: canonicalTags.length,
    robots,
    headings,
    schemaTypes: [...schemaTypes].sort(),
    schemaErrors,
    textHash: mainText ? createHash("sha256").update(mainText).digest("hex") : null
  };
}

export function parseSitemap(xml: string, sourceUrl: string, maxUrls = 50_000): string[] {
  if (xml.length > 10_000_000) throw new Error("sitemap_too_large");
  if (/<!DOCTYPE|<!ENTITY/iu.test(xml)) throw new Error("sitemap_unsafe_xml");
  const source = new URL(sourceUrl);
  const urls: string[] = [];
  const seen = new Set<string>();
  for (const match of xml.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/giu)) {
    const decoded = (match[1] ?? "").replace(/&amp;/gu, "&").trim();
    const url = new URL(decoded);
    if (url.origin !== source.origin) throw new Error("sitemap_external_url");
    url.hash = "";
    const normalized = url.toString();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      urls.push(normalized);
      if (urls.length > maxUrls) throw new Error("sitemap_url_limit");
    }
  }
  if (!urls.length) throw new Error("sitemap_empty");
  return urls;
}

function pageType(url: URL): SeoPageType {
  const keys = [...url.searchParams.keys()];
  if (keys.some((key) => searchParams.test(key)) || /\/(?:search|busqueda|buscar)\/?$/iu.test(url.pathname)) return "search";
  if (keys.some((key) => filterParams.test(key))) return "filter";
  if (url.searchParams.has("page") || /\/page\/\d+/u.test(url.pathname)) return "pagination";
  if (url.searchParams.has("variant")) return "variant";
  if (url.pathname === "/") return "home";
  if (/\/(?:products?|productos?)\//iu.test(url.pathname)) return "product";
  if (/\/(?:categories|collections|categorias?)\//iu.test(url.pathname)) return "category";
  if (/\/(?:pages?|paginas?)\//iu.test(url.pathname)) return "page";
  return "unknown";
}

export function analyzeSeoUrl(input: SeoUrlInput): SeoUrlAnalysis {
  const normalized = normalizeSeoUrl(input.url, input.baseUrl);
  const url = new URL(normalized);
  const type = pageType(url);
  const metadata = input.html ? auditSeoHtml(input.html) : {
    title: null, description: null, canonical: null, canonicalCount: 0, robots: [], headings: [],
    schemaTypes: [], schemaErrors: [], textHash: null
  };
  const reasons: string[] = [];
  let recommendation: SeoRecommendation = "revisar";
  let certainty: SeoCertainty = input.html || input.status ? "verified_by_tool" : "requires_external_verification";
  const robots = [...metadata.robots, input.xRobotsTag ?? ""].join(",").toLowerCase();

  if (input.status && input.status >= 400) {
    recommendation = "corregir";
    reasons.push(`http_${input.status}`);
  } else if (type === "search" || type === "filter") {
    recommendation = "no_indexar";
    reasons.push(type === "search" ? "internal_search_url" : "faceted_filter_url");
  } else if ([...url.searchParams.keys()].some((key) => trackingParams.test(key))) {
    recommendation = "no_indexar";
    reasons.push("tracking_parameter_url");
  } else if (/\b(?:noindex|none)\b/u.test(robots)) {
    recommendation = "no_indexar";
    reasons.push("noindex_directive");
  } else if (metadata.canonicalCount > 1) {
    recommendation = "corregir";
    reasons.push("multiple_canonicals");
  } else if (metadata.canonical) {
    try {
      const canonical = normalizeSeoUrl(metadata.canonical, input.baseUrl);
      if (type === "pagination" && canonical !== normalized) {
        recommendation = "corregir";
        reasons.push("pagination_not_self_canonical");
      } else if (type === "variant" && canonical !== normalized) {
        recommendation = "no_indexar";
        reasons.push("variant_canonical_to_parent");
      } else if (canonical === normalized && ["home", "product", "category", "page", "pagination"].includes(type)) {
        recommendation = "indexar";
        reasons.push("self_canonical_candidate");
      }
    } catch {
      recommendation = "corregir";
      reasons.push("invalid_canonical");
    }
  }

  if (input.html) {
    if (!metadata.title) reasons.push("missing_title");
    if (!metadata.description) reasons.push("missing_meta_description");
    const h1s = metadata.headings.filter((heading) => heading.level === 1 && heading.text);
    if (h1s.length !== 1) reasons.push(h1s.length ? "multiple_h1" : "missing_h1");
    if (metadata.schemaErrors.length) reasons.push("invalid_json_ld");
    if (reasons.some((reason) => ["missing_title", "multiple_h1", "missing_h1", "invalid_json_ld"].includes(reason)) && recommendation === "indexar") {
      recommendation = "corregir";
    }
  }

  const google = input.googleInspection;
  if (google) {
    const merged = applyGoogleInspection({ recommendation, reasons, evidence: {} }, google);
    recommendation = merged.recommendation;
    certainty = merged.certainty;
    reasons.splice(0, reasons.length, ...merged.reasons);
  } else {
    reasons.push("search_console_verification_pending");
    if (!input.html && !input.status) certainty = "requires_external_verification";
  }

  return {
    url: normalized,
    pageType: type,
    recommendation,
    certainty,
    reasons: [...new Set(reasons)],
    evidence: {
      sources: input.sources ?? ["manual"],
      status: input.status ?? null,
      googleInspection: google ?? null,
      observedAt: new Date().toISOString()
    },
    metadata
  };
}

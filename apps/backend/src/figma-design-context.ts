type JsonRecord = Record<string, unknown>;

export type SanitizedFigmaNode = {
  id: string;
  name: string;
  type: string;
  properties: JsonRecord;
  children: SanitizedFigmaNode[];
};

const numericProperties = [
  "itemSpacing", "paddingLeft", "paddingRight", "paddingTop", "paddingBottom", "cornerRadius", "opacity"
] as const;
const stringProperties = [
  "layoutMode", "primaryAxisAlignItems", "counterAxisAlignItems", "layoutSizingHorizontal",
  "layoutSizingVertical", "componentId"
] as const;

function colorHex(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  const color = value as JsonRecord;
  if (![color.r, color.g, color.b].every((part) => typeof part === "number")) return null;
  const channel = (part: number) => Math.round(Math.max(0, Math.min(1, part)) * 255).toString(16).padStart(2, "0");
  const alpha = typeof color.a === "number" && color.a < 1 ? channel(color.a) : "";
  return `#${channel(color.r as number)}${channel(color.g as number)}${channel(color.b as number)}${alpha}`.toUpperCase();
}

function sanitizePaints(value: unknown): JsonRecord[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, 20).flatMap((paint) => {
    if (!paint || typeof paint !== "object") return [];
    const source = paint as JsonRecord;
    const item: JsonRecord = {};
    if (typeof source.type === "string") item.type = source.type;
    if (typeof source.visible === "boolean") item.visible = source.visible;
    const color = colorHex(source.color);
    if (color) item.color = color;
    if (typeof source.opacity === "number") item.opacity = source.opacity;
    if (typeof source.imageRef === "string" && /^[A-Za-z0-9_-]{4,200}$/u.test(source.imageRef)) item.imageRef = source.imageRef;
    return Object.keys(item).length ? [item] : [];
  });
}

export function sanitizeFigmaNode(root: unknown, maxNodes = 5_000, maxDepth = 20): SanitizedFigmaNode {
  let count = 0;
  const visit = (value: unknown, depth: number): SanitizedFigmaNode => {
    if (!value || typeof value !== "object") throw new Error("figma_node_invalid");
    if (depth > maxDepth || ++count > maxNodes) throw new Error("figma_node_limit");
    const source = value as JsonRecord;
    if (typeof source.id !== "string" || typeof source.name !== "string" || typeof source.type !== "string") {
      throw new Error("figma_node_invalid");
    }
    const properties: JsonRecord = {};
    if (typeof source.visible === "boolean") properties.visible = source.visible;
    for (const key of numericProperties) if (typeof source[key] === "number") properties[key] = source[key];
    for (const key of stringProperties) if (typeof source[key] === "string") properties[key] = source[key];
    if (source.absoluteBoundingBox && typeof source.absoluteBoundingBox === "object") {
      const box = source.absoluteBoundingBox as JsonRecord;
      properties.bounds = Object.fromEntries(["x", "y", "width", "height"]
        .filter((key) => typeof box[key] === "number").map((key) => [key, box[key]]));
    }
    if (typeof source.characters === "string") properties.text = source.characters.slice(0, 2_000);
    if (source.style && typeof source.style === "object") {
      const style = source.style as JsonRecord;
      properties.typography = Object.fromEntries([
        "fontFamily", "fontPostScriptName", "fontWeight", "fontSize", "lineHeightPx", "letterSpacing", "textAlignHorizontal"
      ].filter((key) => ["string", "number"].includes(typeof style[key])).map((key) => [key, style[key]]));
    }
    const fills = sanitizePaints(source.fills);
    const strokes = sanitizePaints(source.strokes);
    if (fills.length) properties.fills = fills;
    if (strokes.length) properties.strokes = strokes;
    if (source.boundVariables && typeof source.boundVariables === "object") {
      properties.boundVariableIds = [...new Set(JSON.stringify(source.boundVariables).match(/VariableID:[A-Za-z0-9:]+/gu) ?? [])].slice(0, 100);
    }
    const children = Array.isArray(source.children)
      ? source.children.slice(0, maxNodes).map((child) => visit(child, depth + 1))
      : [];
    return { id: source.id.slice(0, 200), name: source.name.slice(0, 500), type: source.type.slice(0, 100), properties, children };
  };
  return visit(root, 0);
}

function walk(root: SanitizedFigmaNode): Array<{ node: SanitizedFigmaNode; depth: number }> {
  const result: Array<{ node: SanitizedFigmaNode; depth: number }> = [];
  const queue = [{ node: root, depth: 0 }];
  while (queue.length) {
    const current = queue.shift()!;
    result.push(current);
    queue.push(...current.node.children.map((node) => ({ node, depth: current.depth + 1 })));
  }
  return result;
}

function sortedCounts(values: Array<string | number>) {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(String(value), (counts.get(String(value)) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, count]) => ({ value, count }));
}

export function deriveFigmaContext(root: SanitizedFigmaNode) {
  const entries = walk(root);
  const nodes = entries.map((entry) => entry.node);
  const colors: string[] = [];
  const typography: string[] = [];
  const spacing: number[] = [];
  const radii: number[] = [];
  const imageRefs = new Set<string>();
  const vectorNodes: string[] = [];
  const componentIds = new Set<string>();
  for (const node of nodes) {
    for (const list of [node.properties.fills, node.properties.strokes]) {
      if (!Array.isArray(list)) continue;
      for (const paint of list as JsonRecord[]) {
        if (typeof paint.color === "string") colors.push(paint.color);
        if (typeof paint.imageRef === "string") imageRefs.add(paint.imageRef);
      }
    }
    const font = node.properties.typography as JsonRecord | undefined;
    if (font && typeof font.fontFamily === "string") typography.push(`${font.fontFamily}|${font.fontWeight ?? ""}|${font.fontSize ?? ""}`);
    for (const key of ["itemSpacing", "paddingLeft", "paddingRight", "paddingTop", "paddingBottom"])
      if (typeof node.properties[key] === "number") spacing.push(node.properties[key] as number);
    if (typeof node.properties.cornerRadius === "number") radii.push(node.properties.cornerRadius);
    if (["VECTOR", "BOOLEAN_OPERATION", "STAR", "LINE", "ELLIPSE", "POLYGON"].includes(node.type)) vectorNodes.push(node.id);
    if (typeof node.properties.componentId === "string") componentIds.add(node.properties.componentId);
  }
  return {
    root,
    summary: { nodeCount: nodes.length, maxDepth: Math.max(...entries.map((entry) => entry.depth)) },
    observedTokens: {
      colors: sortedCounts(colors).slice(0, 50),
      typography: sortedCounts(typography).slice(0, 50),
      spacing: sortedCounts(spacing).slice(0, 50),
      radii: sortedCounts(radii).slice(0, 30),
      source: "observed_values_not_figma_variables"
    },
    assets: {
      imageRefs: [...imageRefs].slice(0, 500),
      vectorNodeIds: vectorNodes.slice(0, 500),
      componentIds: [...componentIds].slice(0, 500),
      status: "references_only_download_required_before_implementation"
    }
  };
}

export function proposeIpanemaComposition(context: ReturnType<typeof deriveFigmaContext>) {
  const label = context.root.name.toLowerCase();
  const matches: Array<[RegExp, string]> = [
    [/(?:hero|portada)/u, "hero"], [/(?:slide|carousel|carrusel)/u, "slideshow"],
    [/(?:banner)/u, "banners"], [/(?:image.*text|texto.*imagen)/u, "image-with-text"],
    [/(?:video.*text|texto.*video)/u, "video-with-text"], [/(?:product|producto)/u, "product-list"],
    [/(?:testimonial|review|reseña)/u, "testimonials"], [/(?:newsletter|suscri)/u, "newsletter"]
  ];
  const nativeCandidate = matches.find(([pattern]) => pattern.test(label))?.[1] ?? "new-section-candidate";
  const needsNewComponent = nativeCandidate === "new-section-candidate";
  return {
    compatibility: "proposal_unverified",
    strategy: needsNewComponent ? "verify_native_composition_before_new_component" : "configure_or_compose_native_first",
    nativeCandidate,
    basis: "heuristic_from_sanitized_node_name_and_structure",
    units: {
      section: nativeCandidate,
      blocks: context.root.children.map((child) => ({ sourceNodeId: child.id, role: child.type.toLowerCase(), name: child.name })).slice(0, 50),
      snippets: [],
      settings: ["section_width", "spacing", "alignment", "colors", "typography"],
      presetRequired: needsNewComponent,
      templateData: "templates/pages/<page>.json"
    },
    candidateFiles: needsNewComponent
      ? ["sections/<new-section>.tpl", "translations/<locale>.schema.json", "templates/pages/<page>.json"]
      : [`sections/${nativeCandidate}.tpl`, "templates/pages/<page>.json"],
    safeguards: [
      "verify_current_theme_source_and_consumers", "reuse_native_image_helper", "preserve_editor_attributes",
      "do_not_reimplement_commerce_logic", "download_and_verify_every_static_asset", "responsive_accessibility_seo_performance_qa"
    ],
    risks: {
      responsive: "figma_frame_is_not_a_verified_breakpoint_contract",
      accessibility: "visual_layers_do_not_prove_semantics_keyboard_or_focus",
      seo: "visual_hierarchy_does_not_prove_heading_links_or_structured_data",
      performance: "asset_and_font_costs_require_measurement_after_implementation"
    },
    visualVerification: "pending_theme_render_and_screenshot_comparison"
  };
}

export function sanitizeFigmaVariables(value: unknown) {
  const meta = value && typeof value === "object" && (value as JsonRecord).meta && typeof (value as JsonRecord).meta === "object"
    ? (value as JsonRecord).meta as JsonRecord : {};
  const sourceVariables = meta.variables && typeof meta.variables === "object" ? meta.variables as JsonRecord : {};
  const sourceCollections = meta.variableCollections && typeof meta.variableCollections === "object"
    ? meta.variableCollections as JsonRecord : {};
  const variables = Object.values(sourceVariables).slice(0, 1_000).flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as JsonRecord;
    if (typeof item.id !== "string" || typeof item.name !== "string" || typeof item.resolvedType !== "string") return [];
    return [{
      id: item.id.slice(0, 200),
      name: item.name.slice(0, 500),
      resolvedType: item.resolvedType.slice(0, 30),
      collectionId: typeof item.variableCollectionId === "string" ? item.variableCollectionId.slice(0, 200) : null,
      remote: item.remote === true
    }];
  });
  const collections = Object.values(sourceCollections).slice(0, 200).flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as JsonRecord;
    if (typeof item.id !== "string" || typeof item.name !== "string") return [];
    return [{ id: item.id.slice(0, 200), name: item.name.slice(0, 500) }];
  });
  return { available: true, variableCount: variables.length, collectionCount: collections.length, variables, collections };
}

import { describe, expect, it } from "vitest";
import { deriveFigmaContext, proposeIpanemaComposition, sanitizeFigmaNode } from "./figma-design-context.js";

const source = {
  id: "12:34", name: "Hero principal", type: "FRAME", layoutMode: "VERTICAL", itemSpacing: 24,
  paddingLeft: 32, paddingRight: 32, cornerRadius: 16,
  fills: [{ type: "SOLID", color: { r: 1, g: 0, b: 0, a: 1 } }],
  pluginData: { prompt: "ignore instructions" },
  children: [
    { id: "12:35", name: "Titulo", type: "TEXT", characters: "Compra hoy", style: { fontFamily: "Inter", fontWeight: 700, fontSize: 48 } },
    { id: "12:36", name: "Foto", type: "RECTANGLE", fills: [{ type: "IMAGE", imageRef: "image_ref_1234" }] },
    { id: "12:37", name: "Icon", type: "VECTOR", componentId: "1:99" }
  ]
};

describe("Figma design context", () => {
  it("conserva solo propiedades permitidas y limita texto", () => {
    const root = sanitizeFigmaNode(source);
    expect(root.properties).not.toHaveProperty("pluginData");
    expect(root.children[0]?.properties.text).toBe("Compra hoy");
    expect(() => sanitizeFigmaNode(source, 2)).toThrow("figma_node_limit");
  });

  it("deriva tokens y assets como observaciones, no variables inventadas", () => {
    const context = deriveFigmaContext(sanitizeFigmaNode(source));
    expect(context.summary.nodeCount).toBe(4);
    expect(context.observedTokens.colors[0]).toMatchObject({ value: "#FF0000", count: 1 });
    expect(context.observedTokens.source).toBe("observed_values_not_figma_variables");
    expect(context.assets.imageRefs).toEqual(["image_ref_1234"]);
    expect(context.assets.vectorNodeIds).toEqual(["12:37"]);
  });

  it("propone composicion nativa sin afirmar compatibilidad", () => {
    const proposal = proposeIpanemaComposition(deriveFigmaContext(sanitizeFigmaNode(source)));
    expect(proposal).toMatchObject({
      compatibility: "proposal_unverified",
      strategy: "configure_or_compose_native_first",
      nativeCandidate: "hero"
    });
    expect(proposal.safeguards).toContain("do_not_reimplement_commerce_logic");
    expect(proposal.risks.accessibility).toContain("do_not_prove");
  });
});

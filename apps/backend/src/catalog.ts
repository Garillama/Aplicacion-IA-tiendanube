export type FieldDefinition = {
  key: string;
  label: string;
  secret: boolean;
  required: boolean;
  help: string;
};

export type ConnectorDefinition = {
  id: string;
  name: string;
  auth: "manual-or-oauth" | "oauth" | "mcp-oauth" | "api-key";
  localOnly: true;
  fields: FieldDefinition[];
  capabilities: string[];
};

export const connectors: ConnectorDefinition[] = [
  {
    id: "tiendanube",
    name: "Tiendanube",
    auth: "manual-or-oauth",
    localOnly: true,
    fields: [
      { key: "storeId", label: "ID de tienda", secret: false, required: true, help: "Identificador numerico de la tienda." },
      { key: "accessToken", label: "Token de acceso", secret: true, required: true, help: "Se cifra localmente y nunca se exporta." }
    ],
    capabilities: ["catalog.read", "customers.read", "orders.read", "storefront.read", "storefront.write"]
  },
  {
    id: "google-search-console",
    name: "Google Search Console",
    auth: "oauth",
    localOnly: true,
    fields: [
      { key: "property", label: "Propiedad", secret: false, required: false, help: "Se elige despues de iniciar sesion." }
    ],
    capabilities: ["sites.read", "analytics.read", "url-inspection.read", "sitemaps.read"]
  },
  {
    id: "figma",
    name: "Figma",
    auth: "oauth",
    localOnly: true,
    fields: [
      { key: "fileUrl", label: "URL de Figma", secret: false, required: false, help: "Puede indicarse por tarea." }
    ],
    capabilities: ["files.read", "nodes.read", "assets.read"]
  },
  {
    id: "ubersuggest",
    name: "Ubersuggest MCP",
    auth: "mcp-oauth",
    localOnly: true,
    fields: [],
    capabilities: ["keywords.read", "domain.read", "audit.read", "backlinks.read"]
  },
  {
    id: "openai",
    name: "OpenAI",
    auth: "api-key",
    localOnly: true,
    fields: [
      { key: "apiKey", label: "API key", secret: true, required: true, help: "Llave local del proveedor de IA." }
    ],
    capabilities: ["models.invoke"]
  }
];

export const agents = [
  { id: "orchestrator", name: "Orquestador", capabilities: ["tasks.plan", "tasks.delegate", "reports.create"], tools: ["context.read", "run.summarize"] },
  { id: "tiendanube-builder", name: "Constructor Tiendanube", capabilities: ["storefront.read", "storefront.propose", "storefront.write"], tools: ["context.read", "project.inspect", "workspace.propose"] },
  { id: "seo", name: "SEO e indexacion", capabilities: ["seo.audit", "schema.audit", "url-inspection.read"], tools: ["context.read", "seo.inspect"] },
  { id: "performance", name: "Rendimiento", capabilities: ["performance.audit", "network.inspect"], tools: ["context.read", "performance.inspect"] },
  { id: "figma", name: "Figma a Tiendanube", capabilities: ["figma.read", "storefront.propose"], tools: ["context.read", "figma.inspect", "workspace.propose"] },
  { id: "reviewer", name: "Revisor", capabilities: ["diff.read", "qa.review"], tools: ["context.read", "diff.inspect", "qa.inspect"] },
  { id: "reporter", name: "Reportes", capabilities: ["reports.create", "artifacts.write"], tools: ["context.read", "run.summarize", "report.propose"] }
] as const;

export const tools = [
  { id: "context.read", risk: "read", approval: "never" },
  { id: "run.summarize", risk: "read", approval: "never" },
  { id: "project.inspect", risk: "read", approval: "never" },
  { id: "seo.inspect", risk: "read", approval: "never" },
  { id: "performance.inspect", risk: "read", approval: "never" },
  { id: "figma.inspect", risk: "read", approval: "never" },
  { id: "diff.inspect", risk: "read", approval: "never" },
  { id: "qa.inspect", risk: "read", approval: "never" },
  { id: "workspace.propose", risk: "write-private", approval: "step" },
  { id: "report.propose", risk: "write-private", approval: "step" }
] as const;


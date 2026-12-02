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
      { key: "authMode", label: "Modo de conexion", secret: false, required: true, help: "Token manual u OAuth de Partner." },
      { key: "storeId", label: "ID de tienda", secret: false, required: true, help: "Identificador numerico de la tienda." },
      { key: "userAgent", label: "Identificacion de la app", secret: false, required: true, help: "Nombre y contacto exigidos por Tiendanube." },
      { key: "accessToken", label: "Token de acceso", secret: true, required: false, help: "Requerido en modo manual; se cifra localmente." },
      { key: "appId", label: "ID de aplicacion", secret: false, required: false, help: "Requerido para OAuth de Partner." },
      { key: "clientSecret", label: "Client secret", secret: true, required: false, help: "Requerido para OAuth; nunca se exporta." }
    ],
    capabilities: [
      "store.read", "products.read", "categories.read", "customers.read", "orders.read", "pages.read",
      "sync.poll", "theme.context", "products.propose", "categories.propose", "pages.propose"
    ]
  },
  {
    id: "google-search-console",
    name: "Google Search Console",
    auth: "oauth",
    localOnly: true,
    fields: [
      { key: "clientId", label: "OAuth Client ID", secret: false, required: true, help: "Cliente Desktop de Google Cloud con Search Console habilitado." },
      { key: "property", label: "Propiedad", secret: false, required: false, help: "Se elige despues de iniciar sesion." }
    ],
    capabilities: ["sites.read", "analytics.read", "url-inspection.read", "sitemaps.read", "oauth.pkce"]
  },
  {
    id: "figma",
    name: "Figma",
    auth: "manual-or-oauth",
    localOnly: true,
    fields: [
      { key: "authMode", label: "Modo de conexion", secret: false, required: true, help: "Token personal u OAuth 2." },
      { key: "accessToken", label: "Token personal", secret: true, required: false, help: "Solo modo manual; se cifra localmente." },
      { key: "clientId", label: "OAuth Client ID", secret: false, required: false, help: "Requerido para iniciar sesion con una app Figma." },
      { key: "clientSecret", label: "OAuth Client secret", secret: true, required: false, help: "Se cifra y nunca se exporta." },
      { key: "includeVariables", label: "Variables Enterprise", secret: false, required: false, help: "Solicita file_variables:read cuando el plan lo permite." },
      { key: "fileUrl", label: "URL de archivo o nodo", secret: false, required: false, help: "Se indica por inspeccion." }
    ],
    capabilities: ["files.read", "nodes.read", "renders.read", "variables.read.optional", "design-context.propose", "oauth.pkce"]
  },
  {
    id: "ubersuggest",
    name: "Ubersuggest MCP",
    auth: "mcp-oauth",
    localOnly: true,
    fields: [],
    capabilities: ["keywords.read", "domain.read", "audit.read", "backlinks.read", "mcp.tools.read"]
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
  { id: "tiendanube-builder", name: "Constructor Tiendanube", capabilities: ["storefront.read", "storefront.propose", "storefront.write"], tools: ["context.read", "tiendanube.read", "project.inspect", "workspace.propose", "tiendanube.propose"] },
  { id: "seo", name: "SEO e indexacion", capabilities: ["seo.audit", "schema.audit", "url-inspection.read"], tools: ["context.read", "seo.inspect", "search-console.read", "ubersuggest.read"] },
  { id: "performance", name: "Rendimiento y calidad", capabilities: ["performance.audit", "network.inspect", "accessibility.audit", "responsive.audit", "quality.compare"], tools: ["context.read", "performance.inspect", "qa.inspect"] },
  { id: "figma", name: "Figma a Tiendanube", capabilities: ["figma.read", "design-context.extract", "storefront.propose"], tools: ["context.read", "figma.inspect", "workspace.propose"] },
  { id: "reviewer", name: "Revisor", capabilities: ["diff.read", "qa.review"], tools: ["context.read", "diff.inspect", "qa.inspect"] },
  { id: "reporter", name: "Reportes", capabilities: ["reports.create", "reports.read", "artifacts.write", "artifacts.download"], tools: ["context.read", "run.summarize", "report.propose"] }
] as const;

export const tools = [
  { id: "context.read", risk: "read", approval: "never" },
  { id: "run.summarize", risk: "read", approval: "never" },
  { id: "project.inspect", risk: "read", approval: "never" },
  { id: "seo.inspect", risk: "read", approval: "never" },
  { id: "search-console.read", risk: "external-read", approval: "never" },
  { id: "ubersuggest.read", risk: "external-read", approval: "never" },
  { id: "performance.inspect", risk: "read", approval: "never" },
  { id: "figma.inspect", risk: "read", approval: "never" },
  { id: "diff.inspect", risk: "read", approval: "never" },
  { id: "qa.inspect", risk: "read", approval: "never" },
  { id: "tiendanube.read", risk: "external-read", approval: "never" },
  { id: "workspace.propose", risk: "write-private", approval: "step" },
  { id: "report.propose", risk: "write-private", approval: "step" },
  { id: "tiendanube.propose", risk: "external-write-proposal", approval: "step" }
] as const;


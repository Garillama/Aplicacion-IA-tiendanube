export const TIENDANUBE_API_VERSION = "2025-03";
export const TIENDANUBE_API_ORIGIN = "https://api.tiendanube.com";

export type TiendanubeListResource = "products" | "categories" | "customers" | "orders" | "pages";
export type TiendanubeWritableResource = "products" | "categories" | "pages";

export type TiendanubeResourceDefinition = {
  id: TiendanubeListResource | "store" | "webhooks";
  path: string;
  scope: string | null;
  containsPii: boolean;
  writable: boolean;
  filters: readonly string[];
};

export const tiendanubeResources: readonly TiendanubeResourceDefinition[] = [
  { id: "store", path: "/store", scope: null, containsPii: true, writable: false, filters: ["fields"] },
  {
    id: "products", path: "/products", scope: "read_products", containsPii: false, writable: true,
    filters: ["ids", "since_id", "language", "q", "handle", "category_id", "category_ids", "published",
      "visibility", "free_shipping", "requires_shipping", "product_type", "max_stock", "min_stock",
      "has_promotional_price", "has_weight", "has_all_dimensions", "has_weight_and_all_dimensions",
      "created_at_min", "created_at_max", "updated_at_min", "updated_at_max", "sort_by", "fields"]
  },
  {
    id: "categories", path: "/categories", scope: "read_products", containsPii: false, writable: true,
    filters: ["since_id", "language", "parent_id", "created_at_min", "created_at_max", "updated_at_min",
      "updated_at_max", "fields"]
  },
  {
    id: "customers", path: "/customers", scope: "read_customers", containsPii: true, writable: false,
    filters: ["since_id", "q", "created_at_min", "created_at_max", "updated_at_min", "updated_at_max", "fields"]
  },
  {
    id: "orders", path: "/orders", scope: "read_orders", containsPii: true, writable: false,
    filters: ["since_id", "status", "channels", "payment_status", "shipping_status", "created_at_min",
      "created_at_max", "updated_at_min", "updated_at_max", "completed_at_min", "completed_at_max",
      "fields", "aggregates"]
  },
  {
    id: "pages", path: "/pages", scope: "read_content", containsPii: false, writable: true,
    filters: ["since_id", "language", "published", "created_at_min", "created_at_max", "updated_at_min",
      "updated_at_max", "fields"]
  },
  { id: "webhooks", path: "/webhooks", scope: null, containsPii: false, writable: false, filters: ["since_id", "fields"] }
] as const;

export const tiendanubeCapabilities = {
  apiVersion: TIENDANUBE_API_VERSION,
  localOnly: true,
  inboundWebhooks: false,
  inboundWebhooksReason: "Tiendanube requiere HTTPS publico y esta aplicacion solo escucha en localhost.",
  resources: tiendanubeResources
} as const;

export function listResourceDefinition(resource: TiendanubeListResource) {
  return tiendanubeResources.find((definition) => definition.id === resource)!;
}

import { describe, expect, it, vi } from "vitest";
import type { Database } from "./database.js";
import type { TiendanubeConnectionService } from "./tiendanube-connection.js";
import { TiendanubeSyncEngine } from "./tiendanube-sync-engine.js";

const key = Buffer.alloc(32);

describe("TiendanubeSyncEngine", () => {
  it("persiste solo conteos/checkpoint y nunca cuerpos con PII", async () => {
    const queries: Array<{ sql: string; values: unknown[] }> = [];
    const query = vi.fn(async (sql: string, values: unknown[] = []) => {
      queries.push({ sql, values });
      if (sql.includes("RETURNING *")) {
        return {
          rows: [{
            id: "sync-1",
            connection_id: "connection-1",
            resource: "customers",
            status: "running",
            filters: {},
            max_pages: 10,
            item_count: 0,
            page_count: 0,
            cancellation_requested: false
          }],
          rowCount: 1
        };
      }
      if (sql.includes("SELECT cancellation_requested")) {
        return { rows: [{ cancellation_requested: false }], rowCount: 1 };
      }
      return { rows: [], rowCount: 1 };
    });
    const paginate = vi.fn(async (_resource, _filters, options) => {
      await options.onPage({
        items: [{ id: 1, email: "private@example.test" }],
        totalCount: 1,
        nextUrl: null,
        rateLimit: { limit: 40, remaining: 39, resetMs: 500 }
      }, 1);
      return { itemCount: 1, pageCount: 1, rateLimit: { limit: 40, remaining: 39, resetMs: 500 } };
    });
    const connections = {
      client: vi.fn(async () => ({ client: { paginate }, connection: {} }))
    } as unknown as Pick<TiendanubeConnectionService, "client">;
    const engine = new TiendanubeSyncEngine({ query } as unknown as Database, key, connections);
    await engine.execute("sync-1");
    expect(paginate).toHaveBeenCalledOnce();
    expect(queries.some(({ sql }) => sql.includes("status = 'completed'"))).toBe(true);
    expect(JSON.stringify(queries)).not.toContain("private@example.test");
  });

  it("cancela antes de resolver credenciales si ya fue solicitado", async () => {
    const query = vi.fn(async (sql: string) => {
      if (sql.includes("RETURNING *")) {
        return {
          rows: [{
            id: "sync-2",
            connection_id: "connection-1",
            resource: "products",
            status: "running",
            filters: {},
            max_pages: 1,
            item_count: 0,
            page_count: 0,
            cancellation_requested: true
          }],
          rowCount: 1
        };
      }
      return { rows: [], rowCount: 1 };
    });
    const connections = { client: vi.fn() } as unknown as Pick<TiendanubeConnectionService, "client">;
    const engine = new TiendanubeSyncEngine({ query } as unknown as Database, key, connections);
    await engine.execute("sync-2");
    expect(connections.client).not.toHaveBeenCalled();
    expect(query.mock.calls.some(([sql]) => String(sql).includes("status = 'cancelled'"))).toBe(true);
  });
});

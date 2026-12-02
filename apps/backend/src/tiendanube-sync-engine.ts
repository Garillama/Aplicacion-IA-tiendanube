import type { Database } from "./database.js";
import { SecretVault } from "./security/secret-vault.js";
import { TiendanubeApiError } from "./tiendanube-client.js";
import { TiendanubeConnectionError, TiendanubeConnectionService } from "./tiendanube-connection.js";
import type { TiendanubeListResource } from "./tiendanube-catalog.js";

type SyncRow = {
  id: string;
  connection_id: string;
  resource: TiendanubeListResource;
  status: string;
  filters: Record<string, string | number | boolean>;
  max_pages: number;
  item_count: number;
  page_count: number;
  cancellation_requested: boolean;
};

export class TiendanubeSyncEngine {
  private readonly connections: Pick<TiendanubeConnectionService, "client">;

  constructor(
    private readonly database: Database,
    encryptionKey: Buffer,
    connections?: Pick<TiendanubeConnectionService, "client">
  ) {
    this.connections = connections ?? new TiendanubeConnectionService(database, new SecretVault(encryptionKey));
  }

  async execute(syncId: string): Promise<void> {
    const claimed = await this.database.query<SyncRow>(
      `UPDATE tiendanube_sync_runs
       SET status = 'running', started_at = COALESCE(started_at, now()), error = NULL, updated_at = now()
       WHERE id = $1 AND status = 'queued' RETURNING *`,
      [syncId]
    );
    const sync = claimed.rows[0];
    if (!sync) return;
    if (sync.cancellation_requested) {
      await this.database.query(
        `UPDATE tiendanube_sync_runs SET status = 'cancelled', finished_at = now(), updated_at = now()
         WHERE id = $1`,
        [syncId]
      );
      return;
    }

    const cancellation = new AbortController();
    const cancellationPoll = setInterval(() => {
      void this.database.query<{ cancellation_requested: boolean }>(
        "SELECT cancellation_requested FROM tiendanube_sync_runs WHERE id = $1",
        [syncId]
      ).then((current) => {
        if (current.rows[0]?.cancellation_requested) cancellation.abort();
      }).catch(() => undefined);
    }, 250);
    cancellationPoll.unref();

    try {
      const { client } = await this.connections.client(sync.connection_id);
      let itemCount = 0;
      await client.paginate(sync.resource, sync.filters, {
        maxPages: sync.max_pages,
        maxItems: sync.max_pages * 200,
        signal: AbortSignal.any([cancellation.signal, AbortSignal.timeout(600_000)]),
        onPage: async (page, pageNumber) => {
          itemCount += page.items.length;
          const nextPage = page.nextUrl ? new URL(page.nextUrl).searchParams.get("page") : null;
          await this.database.query(
            `UPDATE tiendanube_sync_runs
             SET item_count = $2, page_count = $3, checkpoint = $4, rate_limit = $5, updated_at = now()
             WHERE id = $1`,
            [syncId, itemCount, pageNumber, { nextPage }, page.rateLimit]
          );
        }
      });
      const current = await this.database.query<{ cancellation_requested: boolean }>(
        "SELECT cancellation_requested FROM tiendanube_sync_runs WHERE id = $1",
        [syncId]
      );
      if (current.rows[0]?.cancellation_requested) {
        await this.database.query(
          `UPDATE tiendanube_sync_runs SET status = 'cancelled', finished_at = now(), updated_at = now()
           WHERE id = $1`,
          [syncId]
        );
        return;
      }
      await this.database.query(
        `UPDATE tiendanube_sync_runs SET status = 'completed', finished_at = now(), updated_at = now()
         WHERE id = $1`,
        [syncId]
      );
    } catch (error) {
      const current = await this.database.query<{ cancellation_requested: boolean }>(
        "SELECT cancellation_requested FROM tiendanube_sync_runs WHERE id = $1",
        [syncId]
      );
      if (current.rows[0]?.cancellation_requested) {
        await this.database.query(
          `UPDATE tiendanube_sync_runs SET status = 'cancelled', finished_at = now(), updated_at = now()
           WHERE id = $1`,
          [syncId]
        );
        return;
      }
      const sanitized = error instanceof TiendanubeApiError
        ? { code: error.code, status: error.status, retryable: error.retryable }
        : error instanceof TiendanubeConnectionError
          ? { code: error.code, retryable: false }
          : { code: "sync_failed", retryable: false };
      await this.database.query(
        `UPDATE tiendanube_sync_runs SET status = 'failed', error = $2, finished_at = now(), updated_at = now()
         WHERE id = $1`,
        [syncId, sanitized]
      );
    } finally {
      clearInterval(cancellationPoll);
    }
  }
}

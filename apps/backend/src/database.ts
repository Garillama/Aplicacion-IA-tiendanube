import { readFile, readdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Pool } = pg;

export type Database = pg.Pool;

export function createDatabase(connectionString: string): Database {
  return new Pool({ connectionString, max: 10 });
}

/** Clave fija (bigint) del advisory lock de sesion que serializa las migraciones. */
export const MIGRATION_LOCK_KEY = "7424260012";

/**
 * Aplica las migraciones pendientes. La API y el worker pueden arrancar a la
 * vez, asi que todo el proceso corre en una sola conexion que retiene un
 * advisory lock de sesion; cada migracion sigue siendo transaccional. El lock se
 * libera siempre; si no se puede liberar explicitamente, la conexion se destruye
 * para que PostgreSQL cierre la sesion y con ella el lock.
 */
export async function runMigrations(database: Database): Promise<void> {
  const currentDirectory = dirname(fileURLToPath(import.meta.url));
  const migrationsDirectory = resolve(currentDirectory, "../migrations");
  const files = (await readdir(migrationsDirectory))
    .filter((file) => file.endsWith(".sql"))
    .sort();

  const client = await database.connect();
  let discardConnection = false;
  let locked = false;
  try {
    await client.query("SELECT pg_advisory_lock($1::bigint)", [MIGRATION_LOCK_KEY]);
    locked = true;

    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version text PRIMARY KEY,
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);

    for (const file of files) {
      const alreadyApplied = await client.query(
        "SELECT 1 FROM schema_migrations WHERE version = $1",
        [file]
      );
      if (alreadyApplied.rowCount) continue;

      const sql = await readFile(resolve(migrationsDirectory, file), "utf8");
      try {
        await client.query("BEGIN");
        await client.query(sql);
        await client.query("INSERT INTO schema_migrations (version) VALUES ($1)", [file]);
        await client.query("COMMIT");
      } catch (error) {
        try {
          await client.query("ROLLBACK");
        } catch {
          discardConnection = true;
        }
        throw error;
      }
    }
  } catch (error) {
    // Si el lock pudo adquirirse sin confirmacion (p. ej. corte de red), no se reutiliza la conexion.
    if (!locked) discardConnection = true;
    throw error;
  } finally {
    if (locked) {
      try {
        await client.query("SELECT pg_advisory_unlock($1::bigint)", [MIGRATION_LOCK_KEY]);
      } catch {
        discardConnection = true;
      }
    }
    client.release(discardConnection ? true : undefined);
  }
}

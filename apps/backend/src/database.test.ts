import { describe, expect, it } from "vitest";
import { MIGRATION_LOCK_KEY, runMigrations, type Database } from "./database.js";

type Sim = { database: Database; log: string[]; applied: Set<string>; locks: { held: boolean; max: number; cur: number } };

function simulate(options: { failOnSql?: boolean; failUnlock?: boolean } = {}): Sim {
  const log: string[] = [];
  const applied = new Set<string>();
  const state = { held: false, max: 0, cur: 0 };
  const waiters: Array<() => void> = [];
  let released = 0;
  const makeClient = () => {
    let holds = false;
    let initDone = false;
    return {
      async query(sql: string, params?: unknown[]) {
        if (sql.includes("pg_advisory_lock")) {
          expect(params).toEqual([MIGRATION_LOCK_KEY]);
          if (state.held) await new Promise<void>((r) => waiters.push(r));
          state.held = true; holds = true; log.push("lock");
          return { rowCount: 0, rows: [] };
        }
        if (sql.includes("pg_advisory_unlock")) {
          if (options.failUnlock) throw new Error("unlock_failed");
          state.held = false; holds = false; log.push("unlock"); waiters.shift()?.();
          return { rowCount: 1, rows: [] };
        }
        await new Promise((r) => setTimeout(r, 1));
        if (!holds) throw new Error("query_without_lock");
        if (sql.startsWith("SELECT 1 FROM schema_migrations")) {
          return { rowCount: applied.has(String(params![0])) ? 1 : 0, rows: [] };
        }
        if (sql.startsWith("INSERT INTO schema_migrations")) { applied.add(String(params![0])); return { rowCount: 1, rows: [] }; }
        if (sql === "BEGIN" || sql === "COMMIT" || sql === "ROLLBACK") { log.push(sql); return { rowCount: 0, rows: [] }; }
        if (!initDone) { initDone = true; return { rowCount: 0, rows: [] }; }
        if (options.failOnSql) throw new Error("migration_failed");
        state.cur += 1; state.max = Math.max(state.max, state.cur);
        log.push("migrate"); state.cur -= 1;
        return { rowCount: 0, rows: [] };
      },
      release(destroy?: boolean) { released += 1; log.push(destroy ? "release:destroy" : "release"); }
    };
  };
  void released;
  return { database: { connect: async () => makeClient() } as unknown as Database, log, applied, locks: state };
}

describe("runMigrations", () => {
  it("serializa ejecuciones concurrentes y aplica cada migracion una sola vez", async () => {
    const sim = simulate();
    await Promise.all([runMigrations(sim.database), runMigrations(sim.database)]);
    const migrations = sim.log.filter((entry) => entry === "migrate").length;
    expect(migrations).toBe(sim.applied.size);
    expect(sim.locks.max).toBe(1);
    expect(sim.log.filter((e) => e === "COMMIT")).toHaveLength(sim.applied.size);
    // el segundo arranque no vuelve a migrar: lock, N migraciones, unlock, lock, unlock
    const firstUnlock = sim.log.indexOf("unlock");
    expect(sim.log.slice(0, firstUnlock).filter((e) => e === "migrate")).toHaveLength(sim.applied.size);
  });

  it("hace rollback, libera el lock y la conexion cuando una migracion falla", async () => {
    const sim = simulate({ failOnSql: true });
    await expect(runMigrations(sim.database)).rejects.toThrow("migration_failed");
    expect(sim.log).toContain("ROLLBACK");
    expect(sim.log).toContain("unlock");
    expect(sim.log.at(-1)).toBe("release");
    expect(sim.applied.size).toBe(0);
  });

  it("destruye la conexion si el unlock falla para que Postgres libere la sesion", async () => {
    const sim = simulate({ failUnlock: true });
    await runMigrations(sim.database);
    expect(sim.log.at(-1)).toBe("release:destroy");
  });
});

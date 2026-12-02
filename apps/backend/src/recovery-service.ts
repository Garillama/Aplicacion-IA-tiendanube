import { randomUUID } from "node:crypto";
import type { Database } from "./database.js";
import {
  portableBundleHash,
  portableConnectionConfig,
  sanitizePortableRemote,
  validatePortableBundle,
  type PortableBundle
} from "./portable-config.js";

export class RecoveryError extends Error {
  constructor(readonly code: string) { super(code); }
}

type ImportSummary = {
  connectionIds: string[];
  profileIds: string[];
  projectSelectionIds: string[];
  counts: { connections: number; providerProfiles: number; pendingProjects: number };
};

function summaryFrom(value: unknown): ImportSummary {
  if (!value || typeof value !== "object") throw new RecoveryError("recovery_summary_invalid");
  const summary = value as Partial<ImportSummary>;
  if (!Array.isArray(summary.connectionIds) || !Array.isArray(summary.profileIds) || !Array.isArray(summary.projectSelectionIds) || !summary.counts) {
    throw new RecoveryError("recovery_summary_invalid");
  }
  return summary as ImportSummary;
}

export async function buildPortableBundle(database: Database): Promise<PortableBundle> {
  const [connections, projects, profiles] = await Promise.all([
    database.query<Record<string, unknown>>("SELECT id, provider, label, config FROM connections ORDER BY provider, label, id"),
    database.query<Record<string, unknown>>("SELECT name, remote_origin, push_policy FROM projects ORDER BY name, id"),
    database.query<Record<string, unknown>>("SELECT provider, label, model, connection_id, config FROM provider_profiles ORDER BY provider, label, id")
  ]);
  const refs = new Map<string, string>();
  const portableConnections = connections.rows.map((row, index) => {
    const ref = `connection-${index + 1}`;
    refs.set(String(row.id), ref);
    return {
      ref,
      provider: String(row.provider),
      label: String(row.label),
      config: portableConnectionConfig(String(row.provider), row.config as Record<string, unknown>),
      reconnectRequired: true as const
    };
  });
  return validatePortableBundle({
    schemaVersion: 2,
    exportedAt: new Date().toISOString(),
    privacy: {
      secretsIncluded: false,
      deviceDataIncluded: false,
      localPathsIncluded: false,
      reconnectOnNewDevice: true
    },
    connections: portableConnections,
    projects: projects.rows.map((row) => ({
      name: String(row.name),
      remoteOrigin: sanitizePortableRemote(typeof row.remote_origin === "string" ? row.remote_origin : null),
      pushPolicy: row.push_policy,
      reselectPath: true
    })),
    providerProfiles: profiles.rows.map((row) => ({
      provider: row.provider,
      label: String(row.label),
      model: String(row.model),
      connectionRef: row.connection_id ? refs.get(String(row.connection_id)) ?? null : null,
      enabled: false,
      config: row.config,
      reconnectRequired: row.provider !== "mock"
    }))
  });
}

export async function applyPortableBundle(database: Database, input: unknown) {
  const bundle = validatePortableBundle(input);
  const hash = portableBundleHash(bundle);
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    const previous = await client.query<Record<string, unknown>>(
      "SELECT * FROM recovery_imports WHERE bundle_hash = $1 FOR UPDATE", [hash]);
    if (previous.rows[0]?.status === "applied") {
      await client.query("COMMIT");
      return { importId: previous.rows[0].id, bundleHash: hash, idempotent: true, summary: previous.rows[0].summary };
    }
    const importId = previous.rows[0] ? String(previous.rows[0].id) : randomUUID();
    if (!previous.rowCount) {
      await client.query(
        "INSERT INTO recovery_imports (id, bundle_hash, schema_version, status) VALUES ($1, $2, 2, 'applied')",
        [importId, hash]
      );
    }
    const connectionIds: string[] = [];
    const connectionMap = new Map<string, string>();
    for (const connection of bundle.connections) {
      const id = randomUUID();
      await client.query(
        `INSERT INTO connections (id, provider, label, status, config, encrypted_secrets)
         VALUES ($1, $2, $3, 'disconnected', $4, NULL)`,
        [id, connection.provider, connection.label, JSON.stringify(connection.config)]
      );
      connectionIds.push(id);
      connectionMap.set(connection.ref, id);
    }
    const profileIds: string[] = [];
    for (const profile of bundle.providerProfiles) {
      const id = randomUUID();
      await client.query(
        `INSERT INTO provider_profiles (id, provider, label, model, connection_id, enabled, config)
         VALUES ($1, $2, $3, $4, $5, false, $6)`,
        [id, profile.provider, profile.label, profile.model,
          profile.connectionRef ? connectionMap.get(profile.connectionRef) : null, JSON.stringify(profile.config)]
      );
      profileIds.push(id);
    }
    const projectSelectionIds: string[] = [];
    for (const project of bundle.projects) {
      const id = randomUUID();
      await client.query(
        `INSERT INTO recovery_project_selections (id, import_id, name, remote_origin, push_policy, status)
         VALUES ($1, $2, $3, $4, $5, 'pending')`,
        [id, importId, project.name, project.remoteOrigin, project.pushPolicy]
      );
      projectSelectionIds.push(id);
    }
    const summary: ImportSummary = {
      connectionIds,
      profileIds,
      projectSelectionIds,
      counts: {
        connections: connectionIds.length,
        providerProfiles: profileIds.length,
        pendingProjects: projectSelectionIds.length
      }
    };
    await client.query(
      `UPDATE recovery_imports SET status = 'applied', summary = $2, rolled_back_at = NULL
       WHERE id = $1`, [importId, JSON.stringify(summary)]);
    await client.query("COMMIT");
    return { importId, bundleHash: hash, idempotent: false, summary };
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function rollbackPortableImport(database: Database, importId: string) {
  const client = await database.connect();
  try {
    await client.query("BEGIN");
    const result = await client.query<Record<string, unknown>>(
      "SELECT * FROM recovery_imports WHERE id = $1 FOR UPDATE", [importId]);
    const row = result.rows[0];
    if (!row) throw new RecoveryError("recovery_import_not_found");
    if (row.status === "rolled_back") {
      await client.query("COMMIT");
      return { importId, status: "rolled_back", idempotent: true };
    }
    const resolved = await client.query(
      "SELECT 1 FROM recovery_project_selections WHERE import_id = $1 AND status = 'resolved' LIMIT 1", [importId]);
    if (resolved.rowCount) throw new RecoveryError("recovery_import_has_resolved_projects");
    const summary = summaryFrom(row.summary);
    await client.query("DELETE FROM provider_profiles WHERE id = ANY($1::uuid[])", [summary.profileIds]);
    await client.query("DELETE FROM connections WHERE id = ANY($1::uuid[])", [summary.connectionIds]);
    await client.query("DELETE FROM recovery_project_selections WHERE import_id = $1", [importId]);
    await client.query(
      "UPDATE recovery_imports SET status = 'rolled_back', rolled_back_at = now() WHERE id = $1", [importId]);
    await client.query("COMMIT");
    return { importId, status: "rolled_back", idempotent: false };
  } catch (error) {
    await client.query("ROLLBACK");
    if (typeof error === "object" && error !== null && "code" in error && error.code === "23503") {
      throw new RecoveryError("recovery_import_in_use");
    }
    throw error;
  } finally {
    client.release();
  }
}

import type { Database } from "./database.js";
import { SecretVault } from "./security/secret-vault.js";
import { TiendanubeClient } from "./tiendanube-client.js";

export type TiendanubeConnectionRow = {
  id: string;
  provider: string;
  label: string;
  status: string;
  config: Record<string, unknown>;
  encrypted_secrets: string | null;
};

export class TiendanubeConnectionError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "TiendanubeConnectionError";
  }
}

export class TiendanubeConnectionService {
  constructor(private readonly database: Database, private readonly vault: SecretVault) {}

  async get(connectionId: string): Promise<TiendanubeConnectionRow> {
    const result = await this.database.query<TiendanubeConnectionRow>(
      "SELECT * FROM connections WHERE id = $1",
      [connectionId]
    );
    const connection = result.rows[0];
    if (!connection || connection.provider !== "tiendanube") {
      throw new TiendanubeConnectionError("tiendanube_connection_not_found", "Conexion Tiendanube inexistente");
    }
    return connection;
  }

  async client(connectionId: string): Promise<{ client: TiendanubeClient; connection: TiendanubeConnectionRow }> {
    const connection = await this.get(connectionId);
    if (!connection.encrypted_secrets) {
      throw new TiendanubeConnectionError("tiendanube_credentials_missing", "La conexion no tiene credenciales");
    }
    const storeId = connection.config.storeId;
    const userAgent = connection.config.userAgent;
    if (typeof storeId !== "string" || typeof userAgent !== "string") {
      throw new TiendanubeConnectionError("tiendanube_config_invalid", "Configuracion Tiendanube incompleta");
    }
    let secrets: Record<string, string>;
    try {
      secrets = this.vault.decrypt(connection.encrypted_secrets, `connection:${connection.id}`);
    } catch {
      throw new TiendanubeConnectionError("tiendanube_credentials_invalid", "No se pudieron abrir las credenciales");
    }
    if (!secrets.accessToken) {
      throw new TiendanubeConnectionError("tiendanube_access_token_missing", "Falta token de acceso");
    }
    return {
      connection,
      client: new TiendanubeClient({ storeId, userAgent, accessToken: secrets.accessToken })
    };
  }
}

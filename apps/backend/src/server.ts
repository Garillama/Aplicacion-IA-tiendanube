import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createDatabase, runMigrations } from "./database.js";

const config = loadConfig();
const database = createDatabase(config.databaseUrl);

await runMigrations(database);
const app = createApp(config, database);

const shutdown = async () => {
  await app.close();
  await database.end();
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

await app.listen({ host: config.apiHost, port: config.apiPort });


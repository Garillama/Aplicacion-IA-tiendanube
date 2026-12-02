import { z } from "zod";

const environmentSchema = z.object({
  APP_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_HOST: z.string().default("127.0.0.1"),
  API_PORT: z.coerce.number().int().min(1).max(65_535).default(4310),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().url(),
  ARTIFACTS_DIR: z.string().default(".local/artifacts"),
  PROJECTS_ROOT_HOST: z.string().min(1),
  PROJECTS_ROOT: z.string().min(1).default("/workspace"),
  WORKSPACES_ROOT: z.string().min(1).default("/data/workspaces"),
  TASK_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(3_600_000).default(600_000),
  LOCAL_SESSION_TOKEN: z.string().min(32),
  LOCAL_ENCRYPTION_KEY: z.string().min(40)
});

export type AppConfig = {
  appEnv: "development" | "test" | "production";
  apiHost: string;
  apiPort: number;
  databaseUrl: string;
  redisUrl: string;
  artifactsDir: string;
  projectsHostRoot: string;
  projectsRoot: string;
  workspacesRoot: string;
  taskTimeoutMs: number;
  localSessionToken: string;
  localEncryptionKey: Buffer;
};

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = environmentSchema.parse(environment);
  const encryptionKey = Buffer.from(parsed.LOCAL_ENCRYPTION_KEY, "base64");

  if (encryptionKey.byteLength !== 32) {
    throw new Error("LOCAL_ENCRYPTION_KEY debe contener exactamente 32 bytes en base64");
  }

  return {
    appEnv: parsed.APP_ENV,
    apiHost: parsed.API_HOST,
    apiPort: parsed.API_PORT,
    databaseUrl: parsed.DATABASE_URL,
    redisUrl: parsed.REDIS_URL,
    artifactsDir: parsed.ARTIFACTS_DIR,
    projectsHostRoot: parsed.PROJECTS_ROOT_HOST,
    projectsRoot: parsed.PROJECTS_ROOT,
    workspacesRoot: parsed.WORKSPACES_ROOT,
    taskTimeoutMs: parsed.TASK_TIMEOUT_MS,
    localSessionToken: parsed.LOCAL_SESSION_TOKEN,
    localEncryptionKey: encryptionKey
  };
}


import { Queue } from "bullmq";

export const TASK_QUEUE = "local-agent-tasks";

export function redisConnectionFromUrl(redisUrl: string) {
  const url = new URL(redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password || undefined,
    maxRetriesPerRequest: null
  };
}

export function createTaskQueue(redisUrl: string) {
  return new Queue(TASK_QUEUE, { connection: redisConnectionFromUrl(redisUrl) });
}


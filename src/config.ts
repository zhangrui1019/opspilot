import 'dotenv/config';

/**
 * Runtime configuration. Keep all environment parsing in one place so the
 * rest of the app never reads process.env directly.
 */
export interface AppConfig {
  port: number;
  databaseUrl: string;
  defaultTenantId: string;
  seedDemo: boolean;
  telegramBotToken?: string;
  telegramChatId?: string;
  aiEnabled: boolean;
  piBin: string;
  piCliJs?: string;
  piModel: string;
  aiTimeoutMs: number;
  aiLanguage: string;
  aiWorkerUrl?: string;
  aiWorkerToken?: string;
  aiWorkerConcurrency: number;
  aiWorkerQueueMax: number;
  briefSchedulerEnabled: boolean;
  briefPushEnabled: boolean;
}

function parsePort(value: string | undefined): number {
  const port = Number(value || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error(`PORT must be a valid port, got: ${value}`);
  }
  return port;
}

function parseBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined) return fallback;
  return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase());
}

export const config: AppConfig = {
  port: parsePort(process.env.PORT),
  databaseUrl:
    process.env.DATABASE_URL || 'postgres://opspilot_app:opspilot_app@localhost:55432/opspilot',
  defaultTenantId:
    process.env.DEFAULT_TENANT_ID || '00000000-0000-0000-0000-000000000001',
  seedDemo: parseBoolean(process.env.SEED_DEMO, true),
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || undefined,
  telegramChatId: process.env.TELEGRAM_CHAT_ID || undefined,
  aiEnabled: parseBoolean(process.env.AI_ENABLED, false),
  piBin: process.env.PI_BIN || (process.platform === 'win32' ? 'pi.cmd' : 'pi'),
  piCliJs: process.env.PI_CLI_JS || undefined,
  piModel: process.env.PI_MODEL || 'ollama/qwen3.5:latest',
  aiTimeoutMs: Number(process.env.AI_TIMEOUT_MS || 90_000),
  aiLanguage: process.env.AI_LANGUAGE || 'en',
  aiWorkerUrl: process.env.AI_WORKER_URL || undefined,
  aiWorkerToken: process.env.AI_WORKER_TOKEN || undefined,
  aiWorkerConcurrency: Math.max(1, Number(process.env.AI_WORKER_CONCURRENCY || 1)),
  aiWorkerQueueMax: Math.max(0, Number(process.env.AI_WORKER_QUEUE_MAX || 10)),
  briefSchedulerEnabled: parseBoolean(process.env.BRIEF_SCHEDULER_ENABLED, false),
  briefPushEnabled: parseBoolean(process.env.BRIEF_PUSH_ENABLED, false)
};

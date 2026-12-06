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
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || undefined
};

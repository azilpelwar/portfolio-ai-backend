import { z } from 'zod';

const requiredText = z.string().trim().min(1);

const schema = z.object({
  DB_HOST: requiredText,
  DB_PORT: z.coerce.number().int().positive(),
  DB_NAME: requiredText,
  DB_USER: requiredText,
  DB_PASSWORD: requiredText,
  DB_SSL: z
    .string()
    .trim()
    .transform((value, ctx) => {
      const normalized = value.toLowerCase();
      if (normalized === 'true' || normalized === '1') {
        return true;
      }
      if (normalized === 'false' || normalized === '0') {
        return false;
      }
      ctx.addIssue({ code: 'custom', message: 'expected true or false' });
      return z.NEVER;
    }),
  TIINGO_API_KEY: z.string().optional(),
  ALPHA_VANTAGE_API_KEY: z.string().optional(),
  LOG_LEVEL: z.string().trim().min(1).default('info'),
  DB_APPLICATION_NAME: z
    .string()
    .optional()
    .transform((value) => (value && value.trim() ? value.trim() : 'capitalpulse-market-data')),
  DRY_RUN: z
    .string()
    .optional()
    .transform((value) => value === 'true' || value === '1'),
});

export type Config = z.infer<typeof schema>;

export type MarketDataCommand = 'sync' | 'backfill' | 'portfolio-snapshot';

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const keys = [...new Set(parsed.error.issues.map((issue) => issue.path.join('.')))];
    throw new Error(`invalid env: ${keys.join(', ')}`);
  }
  return parsed.data;
}

export function requireProviderKeys(config: Config): { TIINGO_API_KEY: string; ALPHA_VANTAGE_API_KEY: string } {
  const tiingo = config.TIINGO_API_KEY?.trim() ?? '';
  const alpha = config.ALPHA_VANTAGE_API_KEY?.trim() ?? '';
  const missing: string[] = [];
  if (!tiingo) {
    missing.push('TIINGO_API_KEY');
  }
  if (!alpha) {
    missing.push('ALPHA_VANTAGE_API_KEY');
  }
  if (missing.length > 0) {
    throw new Error(`invalid env: ${missing.join(', ')}`);
  }
  return { TIINGO_API_KEY: tiingo, ALPHA_VANTAGE_API_KEY: alpha };
}

export function loadCommandConfig(command: MarketDataCommand, env: NodeJS.ProcessEnv = process.env): Config {
  const config = loadConfig(env);
  switch (command) {
    case 'portfolio-snapshot':
      return config;
    case 'sync':
    case 'backfill':
      requireProviderKeys(config);
      return config;
    default: {
      const unexpected: never = command;
      return unexpected;
    }
  }
}

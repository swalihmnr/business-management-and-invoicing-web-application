import { z } from 'zod';
import dotenv from 'dotenv';
import path from 'path';

dotenv.config();
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().positive().default(6060),
  APP_NAME: z.string().default('bizinvoice-licensing-server'),
  MONGODB_URI: z.string().min(1, 'MONGODB_URI is required'),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
  JWT_REFRESH_EXPIRES_IN: z.string().default('30d'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
  TRUST_PROXY: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900_000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(20),
  DEFAULT_TRIAL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  MAX_OFFLINE_LEASE_DAYS: z.coerce.number().int().min(1).max(30).default(7),
  ONLINE_REVALIDATION_HOURS: z.coerce.number().int().min(1).max(168).default(24),
  DEFAULT_MAX_DEVICES: z.coerce.number().int().min(1).max(100).default(2),
  LICENSE_ACTIVE_KEY_ID: z.string().trim().min(2).max(64).default('ed25519-v1'),
  LICENSE_PRIVATE_KEY_PEM: z.string().optional(),
  LICENSE_PRIVATE_KEY_PATH: z.string().optional(),
  LICENSE_PUBLIC_KEYS_JSON: z.string().optional(),
  RAZORPAY_KEY_ID: z.string().optional(),
  RAZORPAY_KEY_SECRET: z.string().optional(),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
  RAZORPAY_PLAN_IDS_JSON: z.string().optional(),
  SMTP_HOST: z.string().default('smtp.gmail.com'),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().default('swalimohd048@gmail.com'),
  SMTP_PASS: z.string().optional().default(''),
  SMTP_FROM: z.string().optional(),
  EMAIL_WEBHOOK_URL: z.string().optional().default(''),
  EMAIL_WEBHOOK_SECRET: z.string().optional().default(''),
  BREVO_API_KEY: z.string().optional().default(''),
  RESEND_API_KEY: z.string().optional().default(''),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal']).default('info'),
});

function loadEnvironment() {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    console.error('Invalid licensing-server environment variables:');
    console.error(JSON.stringify(parsed.error.flatten().fieldErrors, null, 2));
    process.exit(1);
  }
  return parsed.data;
}

export const env = loadEnvironment();
export type Environment = typeof env;


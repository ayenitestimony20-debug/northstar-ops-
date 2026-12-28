import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';

// Supports both `npm --workspace @northstar/api run ...` (cwd=apps/api) and
// container execution from the monorepo root. Existing process env always wins.
loadDotenv({ path: resolve(process.cwd(), '.env'), override: false });
loadDotenv({ path: resolve(process.cwd(), '../../.env'), override: false });

const databaseUrl = process.env['DATABASE_URL'];
const jwtAccessSecret = process.env['JWT_ACCESS_SECRET'];
if (!databaseUrl) throw new Error('DATABASE_URL is required.');
if (!jwtAccessSecret || jwtAccessSecret.length < 48 || /replace|change-me|development-only/i.test(jwtAccessSecret)) {
  throw new Error('JWT_ACCESS_SECRET must be a unique random value of at least 48 characters.');
}

export const env = {
  nodeEnv: process.env['NODE_ENV'] ?? 'development',
  databaseUrl,
  jwtAccessSecret,
  webOrigin: process.env['WEB_ORIGIN'] ?? 'http://localhost:5173',
  port: Number(process.env['PORT'] ?? 4200)
};

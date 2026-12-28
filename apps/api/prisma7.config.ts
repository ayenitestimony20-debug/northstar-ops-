import { config as loadDotenv } from 'dotenv';
import { resolve } from 'node:path';
import { defineConfig } from 'prisma/config';

// Runtime containers inject environment variables. Local CLI execution may load
// the monorepo root .env (npm workspace CWD is apps/api).
loadDotenv({ path: resolve(process.cwd(), '.env'), override: false });
loadDotenv({ path: resolve(process.cwd(), '../../.env'), override: false });

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts'
  },
  datasource: {
    url: process.env['DATABASE_URL'] ?? ''
  }
});

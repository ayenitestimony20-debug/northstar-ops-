const fs = require('node:fs');

function replaceExactly(file, before, after) {
  const current = fs.readFileSync(file, 'utf8');
  if (current.includes(after)) return;
  if (!current.includes(before)) {
    throw new Error(`Expected source block not found in ${file}; refusing an unsafe patch.`);
  }
  fs.writeFileSync(file, current.replace(before, after));
}

replaceExactly(
  'apps/api/src/common/auth.types.ts',
  `import type { Request } from 'express';
export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MANAGER' | 'OPERATOR' | 'VIEWER';
export interface AuthContext { userId: string; membershipId: string; workspaceId: string; role: WorkspaceRole; email: string; }
export interface AuthenticatedRequest extends Request { auth?: AuthContext; }
`,
  `export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MANAGER' | 'OPERATOR' | 'VIEWER';
export interface AuthContext { userId: string; membershipId: string; workspaceId: string; role: WorkspaceRole; email: string; }

// Keep the request shape structural so the API does not rely on an implicit
// Express type package merely to access the bearer header and verified context.
export interface AuthenticatedRequest {
  headers: { authorization?: string | string[]; [key: string]: string | string[] | undefined };
  auth?: AuthContext;
}
`
);

replaceExactly(
  'apps/api/src/common/auth.guard.ts',
  `    const header = request.headers.authorization;
    if (!header?.startsWith('Bearer ')) throw new UnauthorizedException('Bearer access token required.');
`,
  `    const header = request.headers.authorization;
    if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
      throw new UnauthorizedException('Bearer access token required.');
    }
`
);

replaceExactly(
  'apps/api/src/config/env.ts',
  `export const env = {
  nodeEnv: process.env['NODE_ENV'] ?? 'development',
  databaseUrl: process.env['DATABASE_URL'],
  jwtAccessSecret: process.env['JWT_ACCESS_SECRET'],
  webOrigin: process.env['WEB_ORIGIN'] ?? 'http://localhost:5173',
  port: Number(process.env['PORT'] ?? 4200)
};
if (!env.databaseUrl) throw new Error('DATABASE_URL is required.');
if (!env.jwtAccessSecret || env.jwtAccessSecret.length < 48 || /replace|change-me|development-only/i.test(env.jwtAccessSecret)) {
  throw new Error('JWT_ACCESS_SECRET must be a unique random value of at least 48 characters.');
}
`,
  `const databaseUrl = process.env['DATABASE_URL'];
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
`
);

replaceExactly(
  'apps/api/test/integration/inventory.integration.test.ts',
  "${`SKU-${suffix.slice(0, 8)}`}",
  "${`SKU-${suffix.slice(0, 8).toUpperCase()}`}"
);

const modules = [
  'apps/api/src/modules/auth/auth.module.ts',
  'apps/api/src/modules/inventory/inventory.module.ts',
  'apps/api/src/modules/products/products.module.ts',
  'apps/api/src/modules/warehouses/warehouses.module.ts'
];
for (const file of modules) {
  const current = fs.readFileSync(file, 'utf8');
  if (current.includes("import { env } from '../../config/env.js';")) continue;
  const next = current.replace(
    /^(import .*;\n)/m,
    `$1import { env } from '../../config/env.js';\n`
  ).replaceAll("secret: process.env['JWT_ACCESS_SECRET']", 'secret: env.jwtAccessSecret');
  if (next === current) throw new Error(`Could not patch JWT configuration in ${file}`);
  fs.writeFileSync(file, next);
}

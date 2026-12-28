import '../src/config/env.js';
import * as argon2 from 'argon2';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../src/generated/prisma/client.js';

const email = process.env['SEED_OWNER_EMAIL'];
const password = process.env['SEED_OWNER_PASSWORD'];
const databaseUrl = process.env['DATABASE_URL'];
if (!email || !password || !databaseUrl) throw new Error('SEED_OWNER_EMAIL, SEED_OWNER_PASSWORD and DATABASE_URL must be set explicitly.');
if (password.length < 14) throw new Error('SEED_OWNER_PASSWORD must be at least 14 characters.');

const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }) });
try {
  const existing = await prisma.$queryRaw<Array<{id:string}>>`SELECT id::text FROM workspaces WHERE slug=${process.env['SEED_WORKSPACE_SLUG'] ?? 'northstar-demo'}`;
  if (existing[0]) throw new Error('Seed workspace already exists; refusing to overwrite existing demo data.');
  const hash = await argon2.hash(password, { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 });
  await prisma.$transaction(async (tx) => {
    const workspace = await tx.$queryRaw<Array<{id:string}>>`INSERT INTO workspaces(name,slug) VALUES (${process.env['SEED_WORKSPACE_NAME'] ?? 'Northstar Demo'},${process.env['SEED_WORKSPACE_SLUG'] ?? 'northstar-demo'}) RETURNING id::text AS id`;
    const user = await tx.$queryRaw<Array<{id:string}>>`INSERT INTO users(email,full_name,password_hash) VALUES (${email.toLowerCase()},'Northstar Owner',${hash}) RETURNING id::text AS id`;
    const membership = await tx.$queryRaw<Array<{id:string}>>`INSERT INTO memberships(workspace_id,user_id,role) VALUES (${workspace[0]!.id}::uuid,${user[0]!.id}::uuid,'OWNER') RETURNING id::text AS id`;
    await tx.$executeRaw`INSERT INTO warehouses(workspace_id,code,name,is_transit) VALUES (${workspace[0]!.id}::uuid,'TRANSIT','In transit',true),(${workspace[0]!.id}::uuid,'MAIN','Main warehouse',false)`;
    const products = [ ['SKU-1001','USB-C Cable','each',10], ['SKU-1002','Wireless Mouse','each',5], ['SKU-1003','A4 Paper','box',4] ] as const;
    for (const [sku,name,unit,reorder] of products) {
      const p = await tx.$queryRaw<Array<{id:string}>>`INSERT INTO products(workspace_id,sku,name,unit,reorder_point) VALUES (${workspace[0]!.id}::uuid,${sku},${name},${unit},${reorder}) RETURNING id::text AS id`;
      const balance = await tx.$queryRaw<Array<{on_hand:string}>>`INSERT INTO stock_balances(workspace_id,product_id,warehouse_id,on_hand) SELECT ${workspace[0]!.id}::uuid,${p[0]!.id}::uuid,id,${reorder*3} FROM warehouses WHERE workspace_id=${workspace[0]!.id}::uuid AND code='MAIN' RETURNING on_hand::text`;
      await tx.$executeRaw`INSERT INTO stock_movements(workspace_id,product_id,warehouse_id,movement_type,on_hand_delta,reserved_delta,on_hand_after,reserved_after,actor_membership_id,reason) SELECT ${workspace[0]!.id}::uuid,${p[0]!.id}::uuid,id,'OPENING',${reorder*3},0,${balance[0]!.on_hand},0,${membership[0]!.id}::uuid,'Explicit demo seed opening balance' FROM warehouses WHERE workspace_id=${workspace[0]!.id}::uuid AND code='MAIN'`;
    }
  });
  console.log(`Seeded workspace ${process.env['SEED_WORKSPACE_SLUG'] ?? 'northstar-demo'} for ${email}. Save the owner credentials securely.`);
} finally { await prisma.$disconnect(); }

import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import type { AuthContext } from '../../common/auth.types.js';
import type { CreateProductDto } from './products.dto.js';

@Injectable()
export class ProductsService {
  constructor(private readonly prisma: PrismaService) {}
  async list(auth: AuthContext, search = '') {
    const term = search.trim().slice(0, 100);
    return this.prisma.$queryRaw`
      SELECT id::text, sku, name, description, unit, reorder_point::text AS "reorderPoint", active, created_at AS "createdAt"
      FROM products WHERE workspace_id = ${auth.workspaceId}::uuid AND active
        AND (${term} = '' OR sku ILIKE '%' || ${term} || '%' OR name ILIKE '%' || ${term} || '%')
      ORDER BY name ASC LIMIT 200`;
  }
  async create(auth: AuthContext, input: CreateProductDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<Record<string, unknown>>>`
          INSERT INTO products (workspace_id, sku, name, description, unit, reorder_point)
          VALUES (${auth.workspaceId}::uuid, ${input.sku.trim().toUpperCase()}, ${input.name.trim()}, ${input.description?.trim() || null}, ${input.unit}, ${input.reorderPoint ?? 0})
          RETURNING id::text, sku, name, description, unit, reorder_point::text AS "reorderPoint", active`;
        const product = rows[0]!;
        await tx.$executeRaw`INSERT INTO audit_logs (workspace_id, actor_membership_id, action, entity_type, entity_id) VALUES (${auth.workspaceId}::uuid, ${auth.membershipId}::uuid, 'product.created', 'product', ${String(product['id'])}::uuid)`;
        return product;
      });
    } catch (error) {
      const failure = error as { code?: unknown; meta?: { code?: unknown }; message?: unknown };
      const message = String(failure.message ?? '');
      if (['23505', 'P2002'].includes(String(failure.code ?? failure.meta?.code)) || /unique constraint|duplicate key/i.test(message)) throw new ConflictException('That SKU already exists in this workspace.');
      throw error;
    }
  }
}

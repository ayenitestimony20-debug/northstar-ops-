import { ConflictException, Injectable } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service.js';
import type { AuthContext } from '../../common/auth.types.js';
import type { CreateWarehouseDto } from './warehouses.dto.js';
@Injectable()
export class WarehousesService {
  constructor(private readonly prisma: PrismaService) {}
  list(auth: AuthContext) {
    return this.prisma.$queryRaw`SELECT id::text, code, name, is_transit AS "isTransit", active FROM warehouses WHERE workspace_id = ${auth.workspaceId}::uuid AND active ORDER BY is_transit, name`;
  }
  async create(auth: AuthContext, input: CreateWarehouseDto) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<Array<Record<string, unknown>>>`INSERT INTO warehouses (workspace_id, code, name) VALUES (${auth.workspaceId}::uuid, ${input.code.trim().toUpperCase()}, ${input.name.trim()}) RETURNING id::text, code, name, is_transit AS "isTransit"`;
        const warehouse = rows[0]!;
        await tx.$executeRaw`INSERT INTO audit_logs (workspace_id, actor_membership_id, action, entity_type, entity_id) VALUES (${auth.workspaceId}::uuid, ${auth.membershipId}::uuid, 'warehouse.created', 'warehouse', ${String(warehouse['id'])}::uuid)`;
        return warehouse;
      });
    } catch (error) {
      const failure = error as { code?: unknown; meta?: { code?: unknown }; message?: unknown };
      const message = String(failure.message ?? error);
      if (['23505', 'P2002'].includes(String(failure.code ?? failure.meta?.code)) || /unique constraint|duplicate key/i.test(message)) throw new ConflictException('Warehouse code already exists.');
      throw error;
    }
  }
}

import { randomUUID } from 'node:crypto';
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../../database/prisma.service.js';
import type { AuthContext } from '../../common/auth.types.js';
import { requestHash } from './idempotency.js';
import { quantityToUnits, unitsToQuantity } from './quantity.js';
import type { AdjustmentDto, CreateReservationDto, CreateTransferDto } from './inventory.dto.js';

interface BalanceRow {
  product_id: string;
  warehouse_id: string;
  on_hand: string;
  reserved: string;
}

interface NormalizedReservationLine {
  productId: string;
  warehouseId: string;
  quantityUnits: bigint;
}

interface NormalizedTransferLine {
  productId: string;
  quantityUnits: bigint;
}

function inputQuantity(value: number | string): bigint {
  try {
    return quantityToUnits(value);
  } catch (error) {
    throw new BadRequestException(error instanceof Error ? error.message : 'Quantity must have at most four decimal places.');
  }
}

function checkedQuantity(value: bigint): string {
  try {
    return unitsToQuantity(value);
  } catch {
    throw new ConflictException('The requested movement would exceed the supported stock quantity range.');
  }
}

function addLineUnits(current: bigint, increment: bigint): bigint {
  const total = current + increment;
  try {
    unitsToQuantity(total);
  } catch {
    throw new BadRequestException('The combined quantity exceeds the supported stock quantity range.');
  }
  return total;
}

function requireIdempotencyKey(value: string | undefined): string {
  const key = value?.trim();
  if (!key || key.length < 8 || key.length > 128 || !/^[\x21-\x7E]+$/.test(key)) {
    throw new BadRequestException('Provide an Idempotency-Key header between 8 and 128 printable ASCII characters.');
  }
  return key;
}

function normalizeReservationLines(input: CreateReservationDto): NormalizedReservationLine[] {
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 50) {
    throw new BadRequestException('A reservation needs 1–50 lines.');
  }
  const grouped = new Map<string, NormalizedReservationLine>();
  for (const line of input.lines) {
    const quantityUnits = inputQuantity(line.quantity);
    if (quantityUnits <= 0n) throw new BadRequestException('Reservation quantities must be positive.');
    const key = `${line.productId}:${line.warehouseId}`;
    const existing = grouped.get(key);
    if (existing) existing.quantityUnits = addLineUnits(existing.quantityUnits, quantityUnits);
    else grouped.set(key, { productId: line.productId, warehouseId: line.warehouseId, quantityUnits });
  }
  return [...grouped.values()].sort((a, b) =>
    a.productId.localeCompare(b.productId) || a.warehouseId.localeCompare(b.warehouseId)
  );
}

function normalizeTransferLines(input: CreateTransferDto): NormalizedTransferLine[] {
  if (!Array.isArray(input.lines) || input.lines.length < 1 || input.lines.length > 50) {
    throw new BadRequestException('A transfer needs 1–50 lines.');
  }
  const grouped = new Map<string, NormalizedTransferLine>();
  for (const line of input.lines) {
    const quantityUnits = inputQuantity(line.quantity);
    if (quantityUnits <= 0n) throw new BadRequestException('Transfer quantities must be positive.');
    const existing = grouped.get(line.productId);
    if (existing) existing.quantityUnits = addLineUnits(existing.quantityUnits, quantityUnits);
    else grouped.set(line.productId, { productId: line.productId, quantityUnits });
  }
  return [...grouped.values()].sort((a, b) => a.productId.localeCompare(b.productId));
}

function isRetryableTransactionFailure(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const value = error as {
    code?: unknown;
    message?: unknown;
    meta?: { code?: unknown; database_error?: unknown };
    cause?: { code?: unknown; message?: unknown };
  };
  const codes = [value.code, value.meta?.code, value.cause?.code].map(String);
  const messages = [value.message, value.meta?.database_error, value.cause?.message].map(String).join(' ');
  return codes.some((code) => ['P2034', '40001', '40P01'].includes(code)) ||
    /could not serialize access|deadlock detected/i.test(messages);
}

@Injectable()
export class InventoryService {
  constructor(private readonly prisma: PrismaService) {}

  /** Retry bounded PostgreSQL serialization/deadlock failures, not arbitrary errors. */
  private async serializable<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    const maximumAttempts = 3;
    for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
      try {
        return await this.prisma.$transaction(work, { isolationLevel: 'Serializable' });
      } catch (error) {
        if (isRetryableTransactionFailure(error) && attempt < maximumAttempts) {
          await new Promise<void>((resolve) => setTimeout(resolve, 20 * attempt));
          continue;
        }
        const failure = error as {
          code?: unknown;
          meta?: { code?: unknown };
          cause?: { code?: unknown };
        };
        const errorCodes = [failure.code, failure.meta?.code, failure.cause?.code].map(String);
        if (errorCodes.some((code) => ['23505', 'P2002'].includes(code))) {
          throw new ConflictException('A record with these identifying values already exists.');
        }
        throw error;
      }
    }
    throw new ConflictException('The inventory operation could not be serialized. Please retry.');
  }

  async balances(auth: AuthContext, warehouseId?: string) {
    return this.prisma.$queryRaw`
      SELECT b.product_id::text AS "productId", p.sku, p.name AS "productName", p.unit,
             b.warehouse_id::text AS "warehouseId", w.code AS "warehouseCode", w.name AS "warehouseName",
             b.on_hand::text AS "onHand", b.reserved::text AS reserved,
             (b.on_hand - b.reserved)::text AS available,
             p.reorder_point::text AS "reorderPoint"
      FROM stock_balances b
      JOIN products p ON p.id = b.product_id AND p.workspace_id = b.workspace_id
      JOIN warehouses w ON w.id = b.warehouse_id AND w.workspace_id = b.workspace_id
      WHERE b.workspace_id = ${auth.workspaceId}::uuid
        AND (${warehouseId ?? null}::uuid IS NULL OR b.warehouse_id = ${warehouseId ?? null}::uuid)
      ORDER BY p.name, w.name LIMIT 500`;
  }

  async listReservations(auth: AuthContext) {
    return this.prisma.$queryRaw`
      SELECT r.id::text AS id, r.reference, r.status, r.created_at AS "createdAt",
             COALESCE(
               json_agg(json_build_object(
                 'productId', rl.product_id::text,
                 'sku', p.sku,
                 'productName', p.name,
                 'warehouseId', rl.warehouse_id::text,
                 'warehouseCode', w.code,
                 'quantity', rl.quantity::text
               )) FILTER (WHERE rl.id IS NOT NULL),
               '[]'::json
             ) AS lines
      FROM reservations r
      LEFT JOIN reservation_lines rl ON rl.reservation_id = r.id AND rl.workspace_id = r.workspace_id
      LEFT JOIN products p ON p.id = rl.product_id AND p.workspace_id = rl.workspace_id
      LEFT JOIN warehouses w ON w.id = rl.warehouse_id AND w.workspace_id = rl.workspace_id
      WHERE r.workspace_id = ${auth.workspaceId}::uuid
      GROUP BY r.id
      ORDER BY r.created_at DESC LIMIT 100`;
  }

  async listTransfers(auth: AuthContext) {
    return this.prisma.$queryRaw`
      SELECT t.id::text, t.transfer_number AS "transferNumber", t.status,
             source.code AS "fromWarehouseCode", source.name AS "fromWarehouseName",
             destination.code AS "toWarehouseCode", destination.name AS "toWarehouseName",
             transit.code AS "transitWarehouseCode",
             t.created_at AS "createdAt", t.dispatched_at AS "dispatchedAt", t.received_at AS "receivedAt",
             COALESCE(
               json_agg(json_build_object(
                 'productId', tl.product_id::text,
                 'sku', p.sku,
                 'productName', p.name,
                 'quantity', tl.quantity::text
               )) FILTER (WHERE tl.id IS NOT NULL),
               '[]'::json
             ) AS lines
      FROM transfers t
      JOIN warehouses source ON source.id = t.from_warehouse_id AND source.workspace_id = t.workspace_id
      JOIN warehouses destination ON destination.id = t.to_warehouse_id AND destination.workspace_id = t.workspace_id
      JOIN warehouses transit ON transit.id = t.transit_warehouse_id AND transit.workspace_id = t.workspace_id
      LEFT JOIN transfer_lines tl ON tl.transfer_id = t.id AND tl.workspace_id = t.workspace_id
      LEFT JOIN products p ON p.id = tl.product_id AND p.workspace_id = tl.workspace_id
      WHERE t.workspace_id = ${auth.workspaceId}::uuid
      GROUP BY t.id, source.code, source.name, destination.code, destination.name, transit.code
      ORDER BY t.created_at DESC LIMIT 100`;
  }

  async movements(auth: AuthContext, productId: string, warehouseId: string) {
    const scope = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT p.id::text
      FROM products p
      JOIN warehouses w ON w.workspace_id = p.workspace_id
      WHERE p.id = ${productId}::uuid AND w.id = ${warehouseId}::uuid
        AND p.workspace_id = ${auth.workspaceId}::uuid`;
    if (!scope[0]) throw new NotFoundException('Product or warehouse was not found in this workspace.');

    return this.prisma.$queryRaw`
      SELECT id::text, movement_type AS "movementType", on_hand_delta::text AS "onHandDelta",
             reserved_delta::text AS "reservedDelta", on_hand_after::text AS "onHandAfter",
             reserved_after::text AS "reservedAfter", reference_type AS "referenceType",
             reference_id::text AS "referenceId", reason, created_at AS "createdAt"
      FROM stock_movements WHERE workspace_id = ${auth.workspaceId}::uuid
        AND product_id = ${productId}::uuid AND warehouse_id = ${warehouseId}::uuid
      ORDER BY created_at DESC LIMIT 100`;
  }

  async adjust(auth: AuthContext, idempotencyKeyInput: string | undefined, input: AdjustmentDto) {
    const idempotencyKey = requireIdempotencyKey(idempotencyKeyInput);
    const delta = inputQuantity(input.delta);
    if (input.movementType === 'RECEIPT' && delta <= 0n) throw new BadRequestException('Receipt quantity must be positive.');
    if (input.movementType === 'ISSUE' && delta >= 0n) throw new BadRequestException('Issue quantity must be negative.');
    if (input.movementType === 'ADJUSTMENT' && delta === 0n) throw new BadRequestException('Adjustment quantity cannot be zero.');
    if (input.movementType === 'ADJUSTMENT' && !['OWNER', 'ADMIN', 'MANAGER'].includes(auth.role)) {
      throw new ForbiddenException('Count corrections require a manager or higher role.');
    }

    const hash = requestHash(input);
    return this.serializable(async (tx) => {
      const claimed = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO idempotency_records (workspace_id, idempotency_key, request_hash)
        VALUES (${auth.workspaceId}::uuid, ${idempotencyKey}, ${hash})
        ON CONFLICT (workspace_id, idempotency_key) DO NOTHING RETURNING id::text AS id`;
      if (!claimed[0]) {
        const existing = await tx.$queryRaw<Array<{ request_hash: string; response_json: unknown }>>`
          SELECT request_hash, response_json FROM idempotency_records
          WHERE workspace_id = ${auth.workspaceId}::uuid AND idempotency_key = ${idempotencyKey} FOR UPDATE`;
        if (!existing[0] || existing[0].request_hash !== hash) {
          throw new ConflictException('Idempotency key was already used for a different request.');
        }
        if (existing[0].response_json === null) {
          throw new ConflictException('The original request is still being processed; retry shortly.');
        }
        return { ...(existing[0].response_json as Record<string, unknown>), replayed: true };
      }

      const product = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id::text FROM products WHERE id = ${input.productId}::uuid
          AND workspace_id = ${auth.workspaceId}::uuid AND active`;
      const warehouse = await tx.$queryRaw<Array<{ id: string; is_transit: boolean }>>`
        SELECT id::text, is_transit FROM warehouses WHERE id = ${input.warehouseId}::uuid
          AND workspace_id = ${auth.workspaceId}::uuid AND active`;
      if (!product[0] || !warehouse[0]) throw new NotFoundException('Product or warehouse was not found in this workspace.');
      if (warehouse[0].is_transit) throw new BadRequestException('Manual adjustments are not allowed in the in-transit warehouse.');

      await tx.$executeRaw`
        INSERT INTO stock_balances (workspace_id, product_id, warehouse_id)
        VALUES (${auth.workspaceId}::uuid, ${input.productId}::uuid, ${input.warehouseId}::uuid)
        ON CONFLICT DO NOTHING`;
      const rows = await tx.$queryRaw<BalanceRow[]>`
        SELECT product_id::text, warehouse_id::text, on_hand::text, reserved::text
        FROM stock_balances WHERE workspace_id = ${auth.workspaceId}::uuid
          AND product_id = ${input.productId}::uuid AND warehouse_id = ${input.warehouseId}::uuid FOR UPDATE`;
      const before = rows[0]!;
      const beforeOnHand = quantityToUnits(before.on_hand);
      const beforeReserved = quantityToUnits(before.reserved);
      const afterOnHand = beforeOnHand + delta;
      if (afterOnHand < beforeReserved) {
        throw new ConflictException('This change would reduce available stock below zero or invalidate existing reservations.');
      }
      if (afterOnHand < 0n) throw new ConflictException('Insufficient available stock.');

      const updated = await tx.$queryRaw<Array<{ on_hand: string; reserved: string }>>`
        UPDATE stock_balances SET on_hand = ${checkedQuantity(afterOnHand)}, updated_at = now()
        WHERE workspace_id = ${auth.workspaceId}::uuid AND product_id = ${input.productId}::uuid AND warehouse_id = ${input.warehouseId}::uuid
        RETURNING on_hand::text, reserved::text`;
      const after = updated[0]!;
      const movement = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO stock_movements (workspace_id, product_id, warehouse_id, movement_type, on_hand_delta, reserved_delta, on_hand_after, reserved_after, actor_membership_id, reason)
        VALUES (${auth.workspaceId}::uuid, ${input.productId}::uuid, ${input.warehouseId}::uuid, ${input.movementType}, ${unitsToQuantity(delta)}, 0, ${after.on_hand}, ${after.reserved}, ${auth.membershipId}::uuid, ${input.reason})
        RETURNING id::text AS id`;

      const available = quantityToUnits(after.on_hand) - quantityToUnits(after.reserved);
      const response = {
        movementId: movement[0]!.id,
        onHand: after.on_hand,
        reserved: after.reserved,
        available: unitsToQuantity(available),
        replayed: false
      };
      await tx.$executeRaw`
        UPDATE idempotency_records SET response_json = ${JSON.stringify(response)}::jsonb
        WHERE workspace_id = ${auth.workspaceId}::uuid AND idempotency_key = ${idempotencyKey}`;
      await tx.$executeRaw`
        INSERT INTO audit_logs (workspace_id, actor_membership_id, action, entity_type, entity_id, details)
        VALUES (${auth.workspaceId}::uuid, ${auth.membershipId}::uuid, 'inventory.adjusted', 'product', ${input.productId}::uuid,
          ${JSON.stringify({ warehouseId: input.warehouseId, delta: unitsToQuantity(delta), movementType: input.movementType, reason: input.reason })}::jsonb)`;
      return response;
    });
  }

  async reserve(auth: AuthContext, idempotencyKeyInput: string | undefined, input: CreateReservationDto) {
    const idempotencyKey = requireIdempotencyKey(idempotencyKeyInput);
    const lines = normalizeReservationLines(input);
    const hash = requestHash(input);

    return this.serializable(async (tx) => {
      const claimed = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO idempotency_records (workspace_id, idempotency_key, request_hash)
        VALUES (${auth.workspaceId}::uuid, ${idempotencyKey}, ${hash})
        ON CONFLICT (workspace_id, idempotency_key) DO NOTHING RETURNING id::text AS id`;
      if (!claimed[0]) {
        const previous = await tx.$queryRaw<Array<{ request_hash: string; response_json: unknown }>>`
          SELECT request_hash, response_json FROM idempotency_records
          WHERE workspace_id = ${auth.workspaceId}::uuid AND idempotency_key = ${idempotencyKey} FOR UPDATE`;
        if (!previous[0] || previous[0].request_hash !== hash) {
          throw new ConflictException('Idempotency key was already used for a different request.');
        }
        if (previous[0].response_json === null) throw new ConflictException('The original request is still being processed.');
        return { ...(previous[0].response_json as Record<string, unknown>), replayed: true };
      }

      const duplicateReference = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id::text FROM reservations WHERE workspace_id = ${auth.workspaceId}::uuid AND reference = ${input.reference}`;
      if (duplicateReference[0]) throw new ConflictException('A reservation with this reference already exists in this workspace.');

      const reservations = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO reservations (workspace_id, reference, created_by)
        VALUES (${auth.workspaceId}::uuid, ${input.reference}, ${auth.membershipId}::uuid)
        RETURNING id::text AS id`;
      const reservationId = reservations[0]!.id;
      const resultLines: Array<Record<string, unknown>> = [];

      for (const line of lines) {
        const validProduct = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id::text FROM products WHERE workspace_id = ${auth.workspaceId}::uuid AND id = ${line.productId}::uuid AND active`;
        const validWarehouse = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id::text FROM warehouses WHERE workspace_id = ${auth.workspaceId}::uuid AND id = ${line.warehouseId}::uuid AND active AND NOT is_transit`;
        if (!validProduct[0] || !validWarehouse[0]) {
          throw new NotFoundException('Product or physical warehouse was not found in this workspace.');
        }

        await tx.$executeRaw`
          INSERT INTO stock_balances (workspace_id, product_id, warehouse_id)
          VALUES (${auth.workspaceId}::uuid, ${line.productId}::uuid, ${line.warehouseId}::uuid)
          ON CONFLICT DO NOTHING`;
        const rows = await tx.$queryRaw<BalanceRow[]>`
          SELECT product_id::text, warehouse_id::text, on_hand::text, reserved::text
          FROM stock_balances WHERE workspace_id = ${auth.workspaceId}::uuid
            AND product_id = ${line.productId}::uuid AND warehouse_id = ${line.warehouseId}::uuid FOR UPDATE`;
        const balance = rows[0];
        if (!balance) throw new NotFoundException('Product or warehouse does not belong to this workspace.');

        const available = quantityToUnits(balance.on_hand) - quantityToUnits(balance.reserved);
        if (available < line.quantityUnits) {
          throw new ConflictException(`Insufficient stock for product ${line.productId}; available ${unitsToQuantity(available)}.`);
        }
        const reservedAfter = quantityToUnits(balance.reserved) + line.quantityUnits;
        await tx.$executeRaw`
          UPDATE stock_balances SET reserved = ${checkedQuantity(reservedAfter)}, updated_at = now()
          WHERE workspace_id = ${auth.workspaceId}::uuid AND product_id = ${line.productId}::uuid AND warehouse_id = ${line.warehouseId}::uuid`;
        const quantity = unitsToQuantity(line.quantityUnits);
        await tx.$executeRaw`
          INSERT INTO reservation_lines (workspace_id, reservation_id, product_id, warehouse_id, quantity)
          VALUES (${auth.workspaceId}::uuid, ${reservationId}::uuid, ${line.productId}::uuid, ${line.warehouseId}::uuid, ${quantity})`;
        await tx.$executeRaw`
          INSERT INTO stock_movements (workspace_id, product_id, warehouse_id, movement_type, on_hand_delta, reserved_delta, on_hand_after, reserved_after, reference_type, reference_id, actor_membership_id)
          VALUES (${auth.workspaceId}::uuid, ${line.productId}::uuid, ${line.warehouseId}::uuid, 'RESERVE', 0, ${quantity}, ${balance.on_hand}, ${checkedQuantity(reservedAfter)}, 'reservation', ${reservationId}::uuid, ${auth.membershipId}::uuid)`;
        resultLines.push({ productId: line.productId, warehouseId: line.warehouseId, quantity });
      }

      const response = { reservationId, reference: input.reference, status: 'ACTIVE', lines: resultLines, replayed: false };
      await tx.$executeRaw`
        UPDATE idempotency_records SET response_json = ${JSON.stringify(response)}::jsonb
        WHERE workspace_id = ${auth.workspaceId}::uuid AND idempotency_key = ${idempotencyKey}`;
      await tx.$executeRaw`
        INSERT INTO audit_logs (workspace_id, actor_membership_id, action, entity_type, entity_id)
        VALUES (${auth.workspaceId}::uuid, ${auth.membershipId}::uuid, 'inventory.reserved', 'reservation', ${reservationId}::uuid)`;
      return response;
    });
  }

  async reservationAction(auth: AuthContext, reservationId: string, action: 'RELEASE' | 'CONSUME') {
    return this.serializable(async (tx) => {
      const rows = await tx.$queryRaw<Array<{ id: string; status: string }>>`
        SELECT id::text, status FROM reservations
        WHERE workspace_id = ${auth.workspaceId}::uuid AND id = ${reservationId}::uuid FOR UPDATE`;
      const reservation = rows[0];
      if (!reservation) throw new NotFoundException('Reservation not found.');
      const requestedTerminalStatus = action === 'CONSUME' ? 'CONSUMED' : 'RELEASED';
      if (reservation.status === requestedTerminalStatus) {
        return { reservationId, status: requestedTerminalStatus, replayed: true };
      }
      if (reservation.status !== 'ACTIVE') throw new ConflictException(`Reservation is already ${reservation.status.toLowerCase()}.`);

      const lines = await tx.$queryRaw<Array<{ product_id: string; warehouse_id: string; quantity: string }>>`
        SELECT product_id::text, warehouse_id::text, quantity::text FROM reservation_lines
        WHERE workspace_id = ${auth.workspaceId}::uuid AND reservation_id = ${reservationId}::uuid
        ORDER BY product_id, warehouse_id`;
      for (const line of lines) {
        const balances = await tx.$queryRaw<BalanceRow[]>`
          SELECT product_id::text, warehouse_id::text, on_hand::text, reserved::text FROM stock_balances
          WHERE workspace_id = ${auth.workspaceId}::uuid AND product_id = ${line.product_id}::uuid
            AND warehouse_id = ${line.warehouse_id}::uuid FOR UPDATE`;
        const balance = balances[0];
        if (!balance) throw new ConflictException('Reservation balance is missing; no changes were committed.');
        const quantity = quantityToUnits(line.quantity);
        const reservedAfter = quantityToUnits(balance.reserved) - quantity;
        const onHandAfter = quantityToUnits(balance.on_hand) - (action === 'CONSUME' ? quantity : 0n);
        if (reservedAfter < 0n || onHandAfter < 0n) {
          throw new ConflictException('Reservation balance is inconsistent; no changes were committed.');
        }
        const onHand = checkedQuantity(onHandAfter);
        const reserved = checkedQuantity(reservedAfter);
        await tx.$executeRaw`
          UPDATE stock_balances SET on_hand = ${onHand}, reserved = ${reserved}, updated_at = now()
          WHERE workspace_id = ${auth.workspaceId}::uuid AND product_id = ${line.product_id}::uuid AND warehouse_id = ${line.warehouse_id}::uuid`;
        await tx.$executeRaw`
          INSERT INTO stock_movements (workspace_id, product_id, warehouse_id, movement_type, on_hand_delta, reserved_delta, on_hand_after, reserved_after, reference_type, reference_id, actor_membership_id)
          VALUES (${auth.workspaceId}::uuid, ${line.product_id}::uuid, ${line.warehouse_id}::uuid,
            ${action === 'CONSUME' ? 'CONSUME' : 'RELEASE'}, ${action === 'CONSUME' ? checkedQuantity(-quantity) : '0.0000'},
            ${checkedQuantity(-quantity)}, ${onHand}, ${reserved}, 'reservation', ${reservationId}::uuid, ${auth.membershipId}::uuid)`;
      }

      const status = action === 'CONSUME' ? 'CONSUMED' : 'RELEASED';
      await tx.$executeRaw`
        UPDATE reservations SET status = ${status} WHERE workspace_id = ${auth.workspaceId}::uuid AND id = ${reservationId}::uuid`;
      await tx.$executeRaw`
        INSERT INTO audit_logs (workspace_id, actor_membership_id, action, entity_type, entity_id)
        VALUES (${auth.workspaceId}::uuid, ${auth.membershipId}::uuid,
          ${action === 'CONSUME' ? 'inventory.consumed' : 'inventory.released'}, 'reservation', ${reservationId}::uuid)`;
      return { reservationId, status };
    });
  }

  async createTransfer(auth: AuthContext, idempotencyKeyInput: string | undefined, input: CreateTransferDto) {
    const idempotencyKey = requireIdempotencyKey(idempotencyKeyInput);
    if (input.fromWarehouseId === input.toWarehouseId) {
      throw new BadRequestException('Source and destination warehouses must differ.');
    }
    const lines = normalizeTransferLines(input);
    const hash = requestHash(input);

    return this.serializable(async (tx) => {
      const claimed = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO idempotency_records (workspace_id, idempotency_key, request_hash)
        VALUES (${auth.workspaceId}::uuid, ${idempotencyKey}, ${hash})
        ON CONFLICT (workspace_id, idempotency_key) DO NOTHING RETURNING id::text AS id`;
      if (!claimed[0]) {
        const previous = await tx.$queryRaw<Array<{ request_hash: string; response_json: unknown }>>`
          SELECT request_hash, response_json FROM idempotency_records
          WHERE workspace_id = ${auth.workspaceId}::uuid AND idempotency_key = ${idempotencyKey} FOR UPDATE`;
        if (!previous[0] || previous[0].request_hash !== hash) {
          throw new ConflictException('Idempotency key was already used for a different request.');
        }
        if (previous[0].response_json === null) throw new ConflictException('The original request is still being processed.');
        return { ...(previous[0].response_json as Record<string, unknown>), replayed: true };
      }

      const source = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id::text FROM warehouses WHERE workspace_id = ${auth.workspaceId}::uuid
          AND id = ${input.fromWarehouseId}::uuid AND active AND NOT is_transit`;
      const destination = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id::text FROM warehouses WHERE workspace_id = ${auth.workspaceId}::uuid
          AND id = ${input.toWarehouseId}::uuid AND active AND NOT is_transit`;
      const transitWarehouse = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT id::text FROM warehouses WHERE workspace_id = ${auth.workspaceId}::uuid AND is_transit`;
      if (!source[0] || !destination[0] || !transitWarehouse[0]) {
        throw new NotFoundException('A physical warehouse or workspace transit location was not found.');
      }

      const duplicateNumber = `TR-${new Date().toISOString().slice(0, 10).replaceAll('-', '')}-${randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`;
      const transferRows = await tx.$queryRaw<Array<{ id: string }>>`
        INSERT INTO transfers (workspace_id, transfer_number, from_warehouse_id, to_warehouse_id, transit_warehouse_id, created_by)
        VALUES (${auth.workspaceId}::uuid, ${duplicateNumber}, ${input.fromWarehouseId}::uuid,
          ${input.toWarehouseId}::uuid, ${transitWarehouse[0]!.id}::uuid, ${auth.membershipId}::uuid)
        RETURNING id::text AS id`;
      const transferId = transferRows[0]!.id;

      for (const line of lines) {
        const validProduct = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT id::text FROM products WHERE workspace_id = ${auth.workspaceId}::uuid AND id = ${line.productId}::uuid AND active`;
        if (!validProduct[0]) throw new NotFoundException('Product was not found in this workspace.');

        await tx.$executeRaw`
          INSERT INTO stock_balances (workspace_id, product_id, warehouse_id)
          VALUES (${auth.workspaceId}::uuid, ${line.productId}::uuid, ${input.fromWarehouseId}::uuid),
                 (${auth.workspaceId}::uuid, ${line.productId}::uuid, ${transitWarehouse[0]!.id}::uuid)
          ON CONFLICT DO NOTHING`;
        const balances = await tx.$queryRaw<BalanceRow[]>`
          SELECT product_id::text, warehouse_id::text, on_hand::text, reserved::text FROM stock_balances
          WHERE workspace_id = ${auth.workspaceId}::uuid AND product_id = ${line.productId}::uuid
            AND warehouse_id IN (${input.fromWarehouseId}::uuid, ${transitWarehouse[0]!.id}::uuid)
          ORDER BY warehouse_id FOR UPDATE`;
        const origin = balances.find((row) => row.warehouse_id === input.fromWarehouseId);
        const transit = balances.find((row) => row.warehouse_id === transitWarehouse[0]!.id);
        if (!origin || !transit) throw new ConflictException('Stock balances could not be locked.');

        const available = quantityToUnits(origin.on_hand) - quantityToUnits(origin.reserved);
        if (available < line.quantityUnits) {
          throw new ConflictException(`Insufficient available stock for product ${line.productId}; available ${unitsToQuantity(available)}.`);
        }
        const originAfter = checkedQuantity(quantityToUnits(origin.on_hand) - line.quantityUnits);
        const transitAfter = checkedQuantity(quantityToUnits(transit.on_hand) + line.quantityUnits);
        const quantity = unitsToQuantity(line.quantityUnits);

        await tx.$executeRaw`
          UPDATE stock_balances SET on_hand = ${originAfter}, updated_at = now()
          WHERE workspace_id = ${auth.workspaceId}::uuid AND product_id = ${line.productId}::uuid AND warehouse_id = ${input.fromWarehouseId}::uuid`;
        await tx.$executeRaw`
          UPDATE stock_balances SET on_hand = ${transitAfter}, updated_at = now()
          WHERE workspace_id = ${auth.workspaceId}::uuid AND product_id = ${line.productId}::uuid AND warehouse_id = ${transitWarehouse[0]!.id}::uuid`;
        await tx.$executeRaw`
          INSERT INTO transfer_lines (workspace_id, transfer_id, product_id, quantity)
          VALUES (${auth.workspaceId}::uuid, ${transferId}::uuid, ${line.productId}::uuid, ${quantity})`;
        await tx.$executeRaw`
          INSERT INTO stock_movements (workspace_id, product_id, warehouse_id, movement_type, on_hand_delta, reserved_delta, on_hand_after, reserved_after, reference_type, reference_id, actor_membership_id)
          VALUES
            (${auth.workspaceId}::uuid, ${line.productId}::uuid, ${input.fromWarehouseId}::uuid, 'TRANSFER_OUT', ${checkedQuantity(-line.quantityUnits)}, 0, ${originAfter}, ${origin.reserved}, 'transfer', ${transferId}::uuid, ${auth.membershipId}::uuid),
            (${auth.workspaceId}::uuid, ${line.productId}::uuid, ${transitWarehouse[0]!.id}::uuid, 'TRANSFER_IN', ${quantity}, 0, ${transitAfter}, ${transit.reserved}, 'transfer', ${transferId}::uuid, ${auth.membershipId}::uuid)`;
      }

      await tx.$executeRaw`
        UPDATE transfers SET status = 'IN_TRANSIT', dispatched_at = now()
        WHERE workspace_id = ${auth.workspaceId}::uuid AND id = ${transferId}::uuid`;
      await tx.$executeRaw`
        INSERT INTO audit_logs (workspace_id, actor_membership_id, action, entity_type, entity_id)
        VALUES (${auth.workspaceId}::uuid, ${auth.membershipId}::uuid, 'transfer.dispatched', 'transfer', ${transferId}::uuid)`;
      const response = {
        transferId,
        transferNumber: duplicateNumber,
        status: 'IN_TRANSIT',
        transitWarehouseId: transitWarehouse[0]!.id,
        replayed: false
      };
      await tx.$executeRaw`
        UPDATE idempotency_records SET response_json = ${JSON.stringify(response)}::jsonb
        WHERE workspace_id = ${auth.workspaceId}::uuid AND idempotency_key = ${idempotencyKey}`;
      return response;
    });
  }

  async receiveTransfer(auth: AuthContext, transferId: string) {
    return this.serializable(async (tx) => {
      const transferRows = await tx.$queryRaw<Array<{ id: string; status: string; to_warehouse_id: string; transit_warehouse_id: string }>>`
        SELECT id::text, status, to_warehouse_id::text, transit_warehouse_id::text FROM transfers
        WHERE workspace_id = ${auth.workspaceId}::uuid AND id = ${transferId}::uuid FOR UPDATE`;
      const transfer = transferRows[0];
      if (!transfer) throw new NotFoundException('Transfer not found.');
      if (transfer.status === 'RECEIVED') {
        return { transferId, status: 'RECEIVED', replayed: true };
      }
      if (transfer.status !== 'IN_TRANSIT') throw new ConflictException('Only an in-transit transfer can be received.');

      const lines = await tx.$queryRaw<Array<{ product_id: string; quantity: string }>>`
        SELECT product_id::text, quantity::text FROM transfer_lines
        WHERE workspace_id = ${auth.workspaceId}::uuid AND transfer_id = ${transferId}::uuid ORDER BY product_id`;
      for (const line of lines) {
        await tx.$executeRaw`
          INSERT INTO stock_balances (workspace_id, product_id, warehouse_id)
          VALUES (${auth.workspaceId}::uuid, ${line.product_id}::uuid, ${transfer.to_warehouse_id}::uuid)
          ON CONFLICT DO NOTHING`;
        const balances = await tx.$queryRaw<BalanceRow[]>`
          SELECT product_id::text, warehouse_id::text, on_hand::text, reserved::text FROM stock_balances
          WHERE workspace_id = ${auth.workspaceId}::uuid AND product_id = ${line.product_id}::uuid
            AND warehouse_id IN (${transfer.transit_warehouse_id}::uuid, ${transfer.to_warehouse_id}::uuid)
          ORDER BY warehouse_id FOR UPDATE`;
        const transit = balances.find((row) => row.warehouse_id === transfer.transit_warehouse_id);
        const destination = balances.find((row) => row.warehouse_id === transfer.to_warehouse_id);
        if (!transit || !destination) throw new ConflictException('Transit or destination balance is missing; receipt aborted.');

        const quantity = quantityToUnits(line.quantity);
        const transitAfterUnits = quantityToUnits(transit.on_hand) - quantity;
        const destinationAfterUnits = quantityToUnits(destination.on_hand) + quantity;
        if (transitAfterUnits < quantityToUnits(transit.reserved)) {
          throw new ConflictException('Transit stock is inconsistent; receipt aborted.');
        }
        const transitAfter = checkedQuantity(transitAfterUnits);
        const destinationAfter = checkedQuantity(destinationAfterUnits);
        await tx.$executeRaw`
          UPDATE stock_balances SET on_hand = ${transitAfter}, updated_at = now()
          WHERE workspace_id = ${auth.workspaceId}::uuid AND product_id = ${line.product_id}::uuid AND warehouse_id = ${transfer.transit_warehouse_id}::uuid`;
        await tx.$executeRaw`
          UPDATE stock_balances SET on_hand = ${destinationAfter}, updated_at = now()
          WHERE workspace_id = ${auth.workspaceId}::uuid AND product_id = ${line.product_id}::uuid AND warehouse_id = ${transfer.to_warehouse_id}::uuid`;
        await tx.$executeRaw`
          INSERT INTO stock_movements (workspace_id, product_id, warehouse_id, movement_type, on_hand_delta, reserved_delta, on_hand_after, reserved_after, reference_type, reference_id, actor_membership_id)
          VALUES
            (${auth.workspaceId}::uuid, ${line.product_id}::uuid, ${transfer.transit_warehouse_id}::uuid, 'TRANSFER_OUT', ${checkedQuantity(-quantity)}, 0, ${transitAfter}, ${transit.reserved}, 'transfer', ${transferId}::uuid, ${auth.membershipId}::uuid),
            (${auth.workspaceId}::uuid, ${line.product_id}::uuid, ${transfer.to_warehouse_id}::uuid, 'TRANSFER_IN', ${checkedQuantity(quantity)}, 0, ${destinationAfter}, ${destination.reserved}, 'transfer', ${transferId}::uuid, ${auth.membershipId}::uuid)`;
      }

      await tx.$executeRaw`
        UPDATE transfers SET status = 'RECEIVED', received_at = now()
        WHERE workspace_id = ${auth.workspaceId}::uuid AND id = ${transferId}::uuid`;
      await tx.$executeRaw`
        INSERT INTO audit_logs (workspace_id, actor_membership_id, action, entity_type, entity_id)
        VALUES (${auth.workspaceId}::uuid, ${auth.membershipId}::uuid, 'transfer.received', 'transfer', ${transferId}::uuid)`;
      return { transferId, status: 'RECEIVED' };
    });
  }
}

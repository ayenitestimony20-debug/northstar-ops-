import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { InventoryService } from '../../src/modules/inventory/inventory.service.js';
import { PrismaService } from '../../src/database/prisma.service.js';
import type { AuthContext } from '../../src/common/auth.types.js';

const enabled = process.env['RUN_DB_TESTS'] === '1';

test('inventory operations are atomic, idempotent, tenant-scoped and fully ledgered', { skip: !enabled }, async () => {
  const prisma = new PrismaService();
  const inventory = new InventoryService(prisma);
  await prisma.$connect();
  const suffix = randomUUID();
  let auth: AuthContext | undefined;
  let productId = '';
  let mainWarehouseId = '';
  let eastWarehouseId = '';

  try {
    const workspace = await prisma.$queryRaw<Array<{ id: string }>>`
      INSERT INTO workspaces (name, slug)
      VALUES (${`Inventory test ${suffix.slice(0, 8)}`}, ${`inventory-${suffix.slice(0, 8)}`})
      RETURNING id::text AS id`;
    const user = await prisma.$queryRaw<Array<{ id: string }>>`
      INSERT INTO users (email, full_name, password_hash)
      VALUES (${`${suffix}@example.test`}, 'Integration Owner', 'test-only-hash')
      RETURNING id::text AS id`;
    const membership = await prisma.$queryRaw<Array<{ id: string; role: string }>>`
      INSERT INTO memberships (workspace_id, user_id, role)
      VALUES (${workspace[0]!.id}::uuid, ${user[0]!.id}::uuid, 'OWNER')
      RETURNING id::text AS id, role`;
    const warehouses = await prisma.$queryRaw<Array<{ id: string; code: string }>>`
      INSERT INTO warehouses (workspace_id, code, name, is_transit)
      VALUES
        (${workspace[0]!.id}::uuid, 'TRANSIT', 'In transit', true),
        (${workspace[0]!.id}::uuid, 'MAIN', 'Main warehouse', false),
        (${workspace[0]!.id}::uuid, 'EAST', 'East warehouse', false)
      RETURNING id::text AS id, code`;
    const product = await prisma.$queryRaw<Array<{ id: string }>>`
      INSERT INTO products (workspace_id, sku, name)
      VALUES (${workspace[0]!.id}::uuid, ${`SKU-${suffix.slice(0, 8).toUpperCase()}`}, 'Integration product')
      RETURNING id::text AS id`;

    productId = product[0]!.id;
    mainWarehouseId = warehouses.find((warehouse) => warehouse.code === 'MAIN')!.id;
    eastWarehouseId = warehouses.find((warehouse) => warehouse.code === 'EAST')!.id;
    auth = {
      userId: user[0]!.id,
      membershipId: membership[0]!.id,
      workspaceId: workspace[0]!.id,
      role: 'OWNER',
      email: `${suffix}@example.test`
    };

    await prisma.$executeRaw`
      INSERT INTO stock_balances (workspace_id, product_id, warehouse_id, on_hand)
      VALUES (${auth.workspaceId}::uuid, ${productId}::uuid, ${mainWarehouseId}::uuid, 20)`;
    await prisma.$executeRaw`
      INSERT INTO stock_movements (workspace_id, product_id, warehouse_id, movement_type, on_hand_delta, reserved_delta, on_hand_after, reserved_after, actor_membership_id, reason)
      VALUES (${auth.workspaceId}::uuid, ${productId}::uuid, ${mainWarehouseId}::uuid, 'OPENING', 20, 0, 20, 0, ${auth.membershipId}::uuid, 'Test opening balance')`;

    const adjustment = {
      productId,
      warehouseId: mainWarehouseId,
      delta: 2,
      movementType: 'RECEIPT' as const,
      reason: 'Integration receipt'
    };
    const adjusted = await inventory.adjust(auth, `adjust-${suffix}`, adjustment);
    const adjustmentReplay = await inventory.adjust(auth, `adjust-${suffix}`, adjustment);
    assert.equal(adjustmentReplay.movementId, adjusted.movementId);
    assert.equal(adjustmentReplay.replayed, true);
    await assert.rejects(
      inventory.adjust(auth, `adjust-${suffix}`, { ...adjustment, delta: 3 }),
      ConflictException
    );

    const issued = await inventory.adjust(auth, `issue-${suffix}`, {
      ...adjustment,
      delta: -3,
      movementType: 'ISSUE',
      reason: 'Integration issue'
    });
    assert.equal(issued.onHand, '19.0000');
    await assert.rejects(
      inventory.adjust({ ...auth, role: 'OPERATOR' }, `operator-count-${suffix}`, {
        ...adjustment,
        delta: 1,
        movementType: 'ADJUSTMENT',
        reason: 'Operator must not perform a count correction'
      }),
      ForbiddenException
    );

    const concurrentReservations = await Promise.allSettled([
      inventory.reserve(auth, `reserve-a-${suffix}`, {
        reference: `R-A-${suffix.slice(0, 10)}`,
        lines: [{ productId, warehouseId: mainWarehouseId, quantity: 12 }]
      }),
      inventory.reserve(auth, `reserve-b-${suffix}`, {
        reference: `R-B-${suffix.slice(0, 10)}`,
        lines: [{ productId, warehouseId: mainWarehouseId, quantity: 8 }]
      })
    ]);
    const winners = concurrentReservations.filter((result) => result.status === 'fulfilled');
    const losers = concurrentReservations.filter((result) => result.status === 'rejected');
    assert.equal(winners.length, 1, 'only one concurrent reservation may consume the available quantity');
    assert.equal(losers.length, 1);
    const loser = losers[0];
    if (loser?.status === 'rejected') assert.ok(loser.reason instanceof ConflictException);
    const winner = winners[0];
    if (!winner || winner.status !== 'fulfilled') throw new Error('Expected one successful reservation.');
    await inventory.reservationAction(auth, winner.value.reservationId, 'RELEASE');

    const reservation = await inventory.reserve(auth, `reserve-${suffix}`, {
      reference: `ORDER-${suffix.slice(0, 12)}`,
      lines: [
        { productId, warehouseId: mainWarehouseId, quantity: 2 },
        { productId, warehouseId: mainWarehouseId, quantity: 2 }
      ]
    });
    assert.equal(reservation.status, 'ACTIVE');
    assert.equal((await inventory.balances(auth)).find((row: any) => row.productId === productId && row.warehouseId === mainWarehouseId).available, '15.0000');

    const reservationHistory = await inventory.listReservations(auth) as Array<{ id: string; reference: string; status: string; lines: Array<{ quantity: string }> }>;
    const listedReservation = reservationHistory.find((row) => row.id === reservation.reservationId);
    assert.ok(listedReservation);
    assert.equal(listedReservation.status, 'ACTIVE');
    assert.equal(listedReservation.lines[0]?.quantity, '4.0000');

    await inventory.reservationAction(auth, reservation.reservationId, 'CONSUME');
    const consumeReplay = await inventory.reservationAction(auth, reservation.reservationId, 'CONSUME');
    assert.equal(consumeReplay.replayed, true);
    await assert.rejects(inventory.reservationAction(auth, reservation.reservationId, 'RELEASE'), ConflictException);

    const transferInput = {
      fromWarehouseId: mainWarehouseId,
      toWarehouseId: eastWarehouseId,
      lines: [{ productId, quantity: 2 }, { productId, quantity: 4 }]
    };
    const transfer = await inventory.createTransfer(auth, `transfer-${suffix}`, transferInput);
    const transferReplay = await inventory.createTransfer(auth, `transfer-${suffix}`, transferInput);
    assert.equal(transferReplay.transferId, transfer.transferId);
    assert.equal(transferReplay.replayed, true);

    const afterDispatch = await inventory.balances(auth);
    const mainInTransit = afterDispatch.find((row: any) => row.productId === productId && row.warehouseId === mainWarehouseId);
    const transit = afterDispatch.find((row: any) => row.productId === productId && row.warehouseCode === 'TRANSIT');
    assert.equal(mainInTransit.onHand, '9.0000');
    assert.equal(transit.onHand, '6.0000');

    const transferHistory = await inventory.listTransfers(auth) as Array<{ id: string; transferNumber: string; status: string; lines: Array<{ sku: string; quantity: string }> }>;
    const listedTransfer = transferHistory.find((row) => row.id === transfer.transferId);
    assert.ok(listedTransfer);
    assert.equal(listedTransfer.status, 'IN_TRANSIT');
    assert.equal(listedTransfer.lines[0]?.quantity, '6.0000');
    assert.equal(listedTransfer.lines[0]?.sku.startsWith('SKU-'), true);

    const mainLedger = await inventory.movements(auth, productId, mainWarehouseId) as Array<{ movementType: string; onHandDelta: string }>;
    assert.ok(mainLedger.some((row) => row.movementType === 'TRANSFER_OUT' && row.onHandDelta === '-6.0000'));

    await inventory.receiveTransfer(auth, transfer.transferId);
    const receiveReplay = await inventory.receiveTransfer(auth, transfer.transferId);
    assert.equal(receiveReplay.replayed, true);
    const afterReceipt = await inventory.balances(auth);
    const main = afterReceipt.find((row: any) => row.productId === productId && row.warehouseId === mainWarehouseId);
    const east = afterReceipt.find((row: any) => row.productId === productId && row.warehouseId === eastWarehouseId);
    const transitAfter = afterReceipt.find((row: any) => row.productId === productId && row.warehouseCode === 'TRANSIT');
    assert.equal(main.onHand, '9.0000');
    assert.equal(east.onHand, '6.0000');
    assert.equal(transitAfter.onHand, '0.0000');
    const receivedHistory = await inventory.listTransfers(auth) as Array<{ id: string; status: string; receivedAt: Date | null }>;
    const receivedTransfer = receivedHistory.find((row) => row.id === transfer.transferId);
    assert.equal(receivedTransfer?.status, 'RECEIVED');
    assert.ok(receivedTransfer?.receivedAt);

    const movementRows = await prisma.$queryRaw<Array<{ count: string }>>`
      SELECT count(*)::text AS count FROM stock_movements WHERE workspace_id = ${auth.workspaceId}::uuid`;
    assert.equal(Number(movementRows[0]!.count), 11);
    await assert.rejects(
      prisma.$executeRaw`UPDATE stock_movements SET reason = 'tampered' WHERE workspace_id = ${auth.workspaceId}::uuid`,
      /append-only/
    );
    await assert.rejects(prisma.$executeRaw`TRUNCATE TABLE stock_movements`, /append-only/);
    const foreignWorkspace = await prisma.$queryRaw<Array<{ id: string }>>`
      INSERT INTO workspaces (name, slug)
      VALUES ('Foreign workspace', ${`foreign-${suffix.slice(0, 8)}`})
      RETURNING id::text AS id`;
    await assert.rejects(
      inventory.adjust({ ...auth, workspaceId: foreignWorkspace[0]!.id }, `foreign-${suffix}`, adjustment),
      NotFoundException
    );
    await assert.rejects(
      prisma.$executeRaw`
        UPDATE stock_balances SET reserved = 999
        WHERE workspace_id = ${auth.workspaceId}::uuid AND product_id = ${productId}::uuid AND warehouse_id = ${mainWarehouseId}::uuid`,
      /stock_balances_check|check constraint/i
    );
  } finally {
    // CI provisions a disposable PostgreSQL service for each run. Movement history
    // is intentionally immutable and workspace deletion is not used as a cleanup path.
    await prisma.$disconnect();
  }
});

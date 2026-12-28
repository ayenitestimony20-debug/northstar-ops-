import test from 'node:test';
import assert from 'node:assert/strict';
import { requestHash, stableJson } from '../src/modules/inventory/idempotency.js';
import { quantityToUnits, unitsToQuantity } from '../src/modules/inventory/quantity.js';

test('stable JSON hashes object keys independent of insertion order', () => {
  const a = { quantity: 3, productId: 'p-1', warehouseId: 'w-1' };
  const b = { warehouseId: 'w-1', productId: 'p-1', quantity: 3 };
  assert.equal(stableJson(a), stableJson(b));
  assert.equal(requestHash(a), requestHash(b));
});

test('stable JSON preserves array order', () => {
  assert.notEqual(
    requestHash({ lines: [{ sku: 'A' }, { sku: 'B' }] }),
    requestHash({ lines: [{ sku: 'B' }, { sku: 'A' }] })
  );
});

test('inventory quantities use exact four-decimal integer arithmetic', () => {
  const total = quantityToUnits('0.1000') + quantityToUnits(0.2) + quantityToUnits('0.0001');
  assert.equal(unitsToQuantity(total), '0.3001');
  assert.equal(unitsToQuantity(quantityToUnits('99999999999999.9999')), '99999999999999.9999');
});

test('inventory quantity parser rejects excess precision, scientific notation and NUMERIC overflow', () => {
  assert.throws(() => quantityToUnits('0.00001'), RangeError);
  assert.throws(() => quantityToUnits('1e-4'), RangeError);
  assert.throws(() => quantityToUnits('100000000000000.0000'), RangeError);
  assert.throws(() => unitsToQuantity(1_000_000_000_000_000_000n), RangeError);
});

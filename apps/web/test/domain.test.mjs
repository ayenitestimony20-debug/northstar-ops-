import test from "node:test";
import assert from "node:assert/strict";
import { filterProducts, summarizeInventory } from "../src/domain.mjs";

const products = [
  { id: "1", sku: "WID-100", name: "Steel Washer" },
  { id: "2", sku: "BOLT-200", name: "Hex Bolt" },
  { id: "3", sku: "NUT-300", name: "Lock Nut" }
];

test("product search trims input and matches SKU without case sensitivity", () => {
  assert.deepEqual(filterProducts(products, "  wid- "), [products[0]]);
});

test("product search matches names and returns all rows for an empty query", () => {
  assert.deepEqual(filterProducts(products, "HEX"), [products[1]]);
  assert.deepEqual(filterProducts(products, "   "), products);
});

test("inventory summary counts physical stock and locations, excluding transit", () => {
  const result = summarizeInventory(
    products,
    [{ isTransit: false }, { isTransit: false }, { isTransit: true }],
    [
      { warehouseCode: "LAG-01", onHand: "8.5", available: "2", reorderPoint: "3" },
      { warehouseCode: "ABJ-01", onHand: "10", available: "8", reorderPoint: "4" },
      { warehouseCode: "TRANSIT", onHand: "50", available: "50", reorderPoint: "100" }
    ]
  );

  assert.deepEqual(result, { skus: 3, locations: 2, units: 18.5, low: 1 });
});

test("malformed balance quantities cannot poison totals with NaN", () => {
  const result = summarizeInventory([], [], [
    { warehouseCode: "LAG-01", onHand: "not-a-number", available: "bad", reorderPoint: "0" },
    { warehouseCode: "ABJ-01", onHand: "2.25", available: "1.25", reorderPoint: "1" }
  ]);

  assert.deepEqual(result, { skus: 0, locations: 0, units: 2.25, low: 0 });
});

test("inventory summary handles missing collections", () => {
  assert.deepEqual(summarizeInventory(undefined, null, undefined), {
    skus: 0, locations: 0, units: 0, low: 0
  });
});

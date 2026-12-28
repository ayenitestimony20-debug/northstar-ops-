/**
 * Pure operations-console domain helpers.
 * Kept independent of React so behaviour can be tested with Node's built-in test runner.
 */
export function filterProducts(products, query) {
  const term = String(query ?? "").trim().toLocaleLowerCase();
  const rows = Array.isArray(products) ? products : [];
  if (!term) return rows;
  return rows.filter((product) =>
    String(product.sku ?? "").toLocaleLowerCase().includes(term) ||
    String(product.name ?? "").toLocaleLowerCase().includes(term)
  );
}

function finiteNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

function finiteOrZero(value) {
  return finiteNumber(value) ?? 0;
}

export function summarizeInventory(products, warehouses, balances) {
  const productRows = Array.isArray(products) ? products : [];
  const warehouseRows = Array.isArray(warehouses) ? warehouses : [];
  const balanceRows = Array.isArray(balances) ? balances : [];
  const physicalRows = balanceRows.filter((row) => row.warehouseCode !== "TRANSIT");

  return {
    skus: productRows.length,
    locations: warehouseRows.filter((warehouse) => !warehouse.isTransit).length,
    units: physicalRows.reduce((total, row) => total + finiteOrZero(row.onHand), 0),
    low: physicalRows.filter((row) => {
      const available = finiteNumber(row.available);
      const reorderPoint = finiteNumber(row.reorderPoint);
      return available !== null && reorderPoint !== null && available <= reorderPoint;
    }).length
  };
}

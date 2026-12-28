export interface ProductSearchRow {
  sku?: string;
  name?: string;
}
export interface WarehouseSummaryRow {
  isTransit?: boolean;
}
export interface BalanceSummaryRow {
  warehouseCode?: string;
  onHand?: string | number;
  available?: string | number;
  reorderPoint?: string | number;
}
export interface InventorySummary {
  skus: number;
  locations: number;
  units: number;
  low: number;
}
export function filterProducts<T extends ProductSearchRow>(products: T[] | null | undefined, query: string): T[];
export function summarizeInventory(
  products: unknown[] | null | undefined,
  warehouses: WarehouseSummaryRow[] | null | undefined,
  balances: BalanceSummaryRow[] | null | undefined
): InventorySummary;

const SCALE = 10_000n;
const DECIMAL_PATTERN = /^(-?)(\d+)(?:\.(\d{1,4}))?$/;
const MAX_NUMERIC_18_4_UNITS = 999_999_999_999_999_999n;

/** Converts an API number or PostgreSQL NUMERIC string to exact 1e-4 units. */
export function quantityToUnits(value: number | string): bigint {
  const raw = String(value);
  const match = DECIMAL_PATTERN.exec(raw);
  if (!match) throw new RangeError(`Quantity must be a decimal with at most four places: ${raw}`);

  const sign = match[1] === '-' ? -1n : 1n;
  const whole = BigInt(match[2]!);
  const fraction = BigInt((match[3] ?? '').padEnd(4, '0') || '0');
  const units = sign * (whole * SCALE + fraction);
  if (units > MAX_NUMERIC_18_4_UNITS || units < -MAX_NUMERIC_18_4_UNITS) {
    throw new RangeError('Quantity exceeds PostgreSQL NUMERIC(18,4) range.');
  }
  return units;
}

/** Formats exact 1e-4 units as a PostgreSQL-safe decimal string. */
export function unitsToQuantity(value: bigint): string {
  if (value > MAX_NUMERIC_18_4_UNITS || value < -MAX_NUMERIC_18_4_UNITS) {
    throw new RangeError('Quantity exceeds PostgreSQL NUMERIC(18,4) range.');
  }
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const whole = absolute / SCALE;
  const fraction = (absolute % SCALE).toString().padStart(4, '0');
  return `${negative ? '-' : ''}${whole}.${fraction}`;
}

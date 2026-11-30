/** Human quantity: 0.25 kg → "250 g", 1.5 l → "1.50 l". */
export function fmtQty(q: number, unit: string): string {
  if (unit === "kg" && Math.abs(q) < 1) return `${Math.round(q * 1000)} g`;
  if (unit === "l" && Math.abs(q) < 1) return `${Math.round(q * 1000)} ml`;
  const n = Number.isInteger(q) ? String(q) : q.toFixed(Math.abs(q) < 10 ? 2 : 1);
  return `${n} ${unit}`;
}

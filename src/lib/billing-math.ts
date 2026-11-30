/**
 * Pure bill maths (no I/O), shared by the POS preview, the server and the tests.
 * All money in integer paise; tax rates in basis points (250 = 2.5%).
 */
export type TaxComponent = { label: string; rateBp: number };
export type TaxGroup = { id: string; name: string; components: TaxComponent[] };
export type TaxMode = "gst" | "composition" | "unregistered" | "eco_9_5";

export type BillLineInput = { amount: number; taxGroupId: string };

export type BillInput = {
  lines: BillLineInput[];
  /** Flat bill discount (paise), applied before tax and allocated pro-rata to lines. */
  discount: number;
  /** Loyalty redemption value (paise), treated like a discount. */
  loyaltyValue?: number;
  packing?: number;
  delivery?: number;
  /** Voluntary service charge in bp; 0 unless the guest opted in (CCPA guidelines). */
  serviceChargeBp?: number;
  mode: TaxMode;
  inclusive: boolean;
  roundOff: boolean;
  taxGroups: TaxGroup[];
  defaultTaxGroupId: string;
};

export type TaxLine = { label: string; rateBp: number; amount: number };

export type BillResult = {
  subtotal: number;
  discount: number;
  loyaltyValue: number;
  packing: number;
  delivery: number;
  /** Value before tax of food + charges (service charge excluded). */
  taxable: number;
  taxTotal: number;
  taxes: TaxLine[];
  serviceCharge: number;
  serviceTax: number;
  serviceTaxes: TaxLine[];
  roundOff: number;
  total: number;
  /** Per input line: discount share (paise). */
  lineDiscounts: number[];
};

/** Splits `total` across weights proportionally; remainders go to the largest weights so the parts sum exactly. */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (sum <= 0 || total <= 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const parts = raw.map((r) => Math.floor(r));
  let rest = total - parts.reduce((s, p) => s + p, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), weights[i], i] as const).sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  for (let k = 0; rest > 0; k = (k + 1) % order.length, rest--) parts[order[k][2]]++;
  return parts;
}

function componentsFor(groups: TaxGroup[], id: string, fallback: string): TaxComponent[] {
  return (groups.find((g) => g.id === id) ?? groups.find((g) => g.id === fallback))?.components ?? [];
}

/** Splits a tax amount across components by rate; the last component takes the rounding remainder. */
function splitTax(tax: number, comps: TaxComponent[]): number[] {
  const totalRate = comps.reduce((s, c) => s + c.rateBp, 0);
  if (!comps.length || totalRate <= 0) return comps.map(() => 0);
  const parts = comps.map((c) => Math.round((tax * c.rateBp) / totalRate));
  parts[parts.length - 1] = tax - parts.slice(0, -1).reduce((s, p) => s + p, 0);
  return parts;
}

export function computeBill(input: BillInput): BillResult {
  const amounts = input.lines.map((l) => Math.max(0, Math.round(l.amount)));
  const subtotal = amounts.reduce((s, a) => s + a, 0);
  const loyaltyValue = Math.min(Math.max(0, input.loyaltyValue ?? 0), subtotal);
  const discount = Math.min(Math.max(0, input.discount), subtotal - loyaltyValue);
  const lineDiscounts = allocate(discount + loyaltyValue, amounts);
  const packing = Math.max(0, input.packing ?? 0);
  const delivery = Math.max(0, input.delivery ?? 0);

  // Net (after discount) amount per tax group; charges follow the default group.
  const groups = new Map<string, number>();
  amounts.forEach((a, i) => {
    const gid = input.lines[i].taxGroupId;
    groups.set(gid, (groups.get(gid) ?? 0) + a - lineDiscounts[i]);
  });
  if (packing + delivery > 0) groups.set(input.defaultTaxGroupId, (groups.get(input.defaultTaxGroupId) ?? 0) + packing + delivery);

  const charging = input.mode === "gst";
  const taxMap = new Map<string, TaxLine>();
  const addTax = (map: Map<string, TaxLine>, c: TaxComponent, amount: number) => {
    const k = `${c.label}|${c.rateBp}`;
    const t = map.get(k) ?? { label: c.label, rateBp: c.rateBp, amount: 0 };
    t.amount += amount;
    map.set(k, t);
  };

  let taxable = 0;
  let taxTotal = 0;
  let gross = 0;
  for (const [gid, net] of groups) {
    const comps = charging ? componentsFor(input.taxGroups, gid, input.defaultTaxGroupId) : [];
    const rate = comps.reduce((s, c) => s + c.rateBp, 0);
    if (!charging || rate <= 0) {
      taxable += net;
      gross += net;
      continue;
    }
    if (input.inclusive) {
      const tx = Math.round((net * 10000) / (10000 + rate));
      const tax = net - tx;
      taxable += tx;
      taxTotal += tax;
      gross += net;
      splitTax(tax, comps).forEach((amt, i) => addTax(taxMap, comps[i], amt));
    } else {
      const parts = comps.map((c) => Math.round((net * c.rateBp) / 10000));
      const tax = parts.reduce((s, p) => s + p, 0);
      taxable += net;
      taxTotal += tax;
      gross += net + tax;
      parts.forEach((amt, i) => addTax(taxMap, comps[i], amt));
    }
  }

  // Voluntary service charge: its own line and its own GST, never folded into the food bill.
  const scBp = Math.max(0, input.serviceChargeBp ?? 0);
  const serviceCharge = scBp > 0 ? Math.round((taxable * scBp) / 10000) : 0;
  const serviceTaxMap = new Map<string, TaxLine>();
  let serviceTax = 0;
  if (serviceCharge > 0 && charging) {
    const comps = componentsFor(input.taxGroups, input.defaultTaxGroupId, input.defaultTaxGroupId);
    for (const c of comps) {
      const amt = Math.round((serviceCharge * c.rateBp) / 10000);
      serviceTax += amt;
      addTax(serviceTaxMap, c, amt);
    }
  }

  const before = gross + serviceCharge + serviceTax;
  const total = input.roundOff ? Math.round(before / 100) * 100 : before;
  return {
    subtotal,
    discount,
    loyaltyValue,
    packing,
    delivery,
    taxable,
    taxTotal,
    taxes: [...taxMap.values()],
    serviceCharge,
    serviceTax,
    serviceTaxes: [...serviceTaxMap.values()],
    roundOff: total - before,
    total,
    lineDiscounts,
  };
}

/** Bill-of-supply / tax-note text for each tax mode (printed under the totals). */
export function taxModeNote(mode: TaxMode): string {
  switch (mode) {
    case "composition":
      return "Composition taxable person, not eligible to collect tax on supplies.";
    case "unregistered":
      return "Supplier not registered under GST. No tax charged.";
    case "eco_9_5":
      return "GST on this supply is paid by the e-commerce operator under Section 9(5) of the CGST Act.";
    default:
      return "";
  }
}

export const billTitle = (mode: TaxMode) => (mode === "gst" ? "Tax Invoice" : "Bill of Supply");

import { eq } from "drizzle-orm";
import { headers } from "next/headers";
import { billToken } from "@/lib/sign";
import type { DB } from "@/db";
import { outlets } from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getSettings } from "@/lib/settings";
import type { BillConfig, BillPerms } from "@/components/order/bill-panel";
import type { ComposerPerms, Reasons } from "@/components/order/order-composer";

/** Permission flags + settings the ordering and billing screens need, computed on the server. */
export async function orderUiProps(db: DB, user: SessionUser, outletId: string, billIds: string[] = []) {
  const [cfg, [outlet], h] = await Promise.all([getSettings(db, ["billing", "reasons", "loyalty", "brand"]), db.select({ upiId: outlets.upiId }).from(outlets).where(eq(outlets.id, outletId)).limit(1), headers()]);
  const base = process.env.PUBLIC_URL || `${h.get("x-forwarded-proto") ?? "https"}://${h.get("host")}`;
  const composer: ComposerPerms = { cancelSent: can(user.role, "orders.cancel_sent"), complimentary: can(user.role, "orders.complimentary"), printBill: can(user.role, "bills.print") };
  const reasons: Reasons = { cancel: cfg.reasons.cancel, nc: cfg.reasons.nc };
  const billPerms: BillPerms = {
    settle: can(user.role, "bills.settle"),
    discount: can(user.role, "bills.discount"),
    reopen: can(user.role, "bills.reopen"),
    void: can(user.role, "bills.void"),
    maxDiscountPct: can(user.role, "bills.discount_unlimited") ? null : cfg.billing.cashierMaxDiscountPct,
  };
  const billCfg: BillConfig = {
    serviceChargeEnabled: cfg.billing.serviceChargeEnabled,
    serviceChargeBp: cfg.billing.serviceChargeBp,
    upiId: outlet?.upiId || cfg.billing.upiId,
    upiPayee: cfg.billing.upiPayeeName,
    loyalty: { enabled: cfg.loyalty.enabled, pointValuePaise: cfg.loyalty.pointValuePaise, minRedeemPoints: cfg.loyalty.minRedeemPoints },
    reasons: { discount: cfg.reasons.discount, void: cfg.reasons.void },
    brandName: cfg.brand.name,
    eBill: Object.fromEntries(billIds.map((id) => [id, `${base}/e/${billToken(id)}`])),
  };
  return { composer, reasons, billPerms, billCfg };
}

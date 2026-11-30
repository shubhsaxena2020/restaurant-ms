"use client";

import * as React from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { Banknote, CreditCard, MessageCircle, Plus, Printer, QrCode, RotateCcw, Smartphone, Trash2, UserRound, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { MODE_LABEL, StatusBadge } from "@/components/kit";
import { formatINR, pct } from "@/lib/money";
import { upiLink } from "@/lib/upi";
import { cn } from "@/lib/utils";
import type { OrderView } from "@/server/views";
import { billCustomerAction, discountAction, redeemAction, reopenBillAction, serviceChargeAction, settleAction, voidBillAction } from "@/actions/service";
import { ReasonDialog } from "./reason-dialog";
import { useAct } from "./use-act";
import { useHydrated } from "@/components/use-hydrated";

export type BillPerms = { settle: boolean; discount: boolean; reopen: boolean; void: boolean; maxDiscountPct: number | null };
export type BillConfig = { serviceChargeEnabled: boolean; serviceChargeBp: number; upiId: string; upiPayee: string; loyalty: { enabled: boolean; pointValuePaise: number; minRedeemPoints: number }; reasons: { discount: string[]; void: string[] }; brandName: string; eBill: Record<string, string> };

type Bill = OrderView["bills"][number];

export function BillPanel({ order, perms, cfg }: { order: OrderView; perms: BillPerms; cfg: BillConfig }) {
  const bills = order.bills.filter((b) => b.status !== "void" || order.bills.length === 1);
  if (!bills.length) return null;
  return (
    <div className="grid min-w-0 gap-4" data-testid="bill-panel">
      {bills.map((b) => (
        <BillCard key={b.id} bill={b} order={order} perms={perms} cfg={cfg} />
      ))}
    </div>
  );
}

function Row({ label, value, strong, muted }: { label: React.ReactNode; value: number; strong?: boolean; muted?: boolean }) {
  return (
    <div className={cn("flex justify-between text-sm", strong && "text-base font-semibold", muted && "text-muted-foreground")}>
      <span>{label}</span>
      <span className="tabular">{formatINR(value, { decimals: "always" })}</span>
    </div>
  );
}

function BillCard({ bill, order, perms, cfg }: { bill: Bill; order: OrderView; perms: BillPerms; cfg: BillConfig }) {
  const [act, actPending] = useAct();
  const hydrated = useHydrated();
  const pending = actPending || !hydrated;
  const [voidOpen, setVoidOpen] = React.useState(false);
  const [reopenOpen, setReopenOpen] = React.useState(false);
  const open = bill.status === "open" && order.status === "billed";
  const due = bill.total - bill.paid;
  return (
    <section className="rounded-xl border bg-white shadow-xs" data-testid="bill-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <p className="font-semibold" data-testid="bill-number">
            Bill {bill.number} {bill.splitLabel && <span className="text-xs font-normal text-muted-foreground">(split {bill.splitLabel})</span>}
          </p>
          <p className="text-xs text-muted-foreground">{bill.taxMode === "eco_9_5" ? "GST paid by the aggregator u/s 9(5)" : bill.taxMode === "gst" ? "Tax invoice" : "Bill of supply"}</p>
        </div>
        <div className="flex items-center gap-1.5">
          <StatusBadge status={order.status === "open" && bill.status === "open" ? "reopened" : bill.status} label={order.status === "open" && bill.status === "open" ? "Reopened" : undefined} />
          {cfg.eBill[bill.id] && bill.status !== "void" && (
            <Button asChild variant="outline" size="sm">
              <a
                href={`https://wa.me/${order.customer?.phone ? `91${order.customer.phone}` : ""}?text=${encodeURIComponent(`Thank you for dining at ${cfg.brandName}! Your bill ${bill.number} for ₹${(bill.total / 100).toFixed(2)}: ${cfg.eBill[bill.id]}`)}`}
                target="_blank"
                rel="noreferrer"
                data-testid="ebill-link"
                data-ebill={cfg.eBill[bill.id]}
              >
                <MessageCircle /> WhatsApp e-bill
              </a>
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <Link href={`/print/bill/${bill.id}`} target="_blank" data-testid="print-bill-link">
              <Printer /> Print
            </Link>
          </Button>
        </div>
      </div>
      <div className="grid gap-4 p-4 2xl:grid-cols-2">
        <div className="grid content-start gap-1">
          {bill.items.map((i) => (
            <div key={i.id} className="flex justify-between gap-2 text-sm">
              <span className="min-w-0 truncate">
                {i.qty} × {i.name}
              </span>
              <span className="tabular">{i.amount ? formatINR(i.amount) : "NC"}</span>
            </div>
          ))}
          <div className="my-1 border-t border-dashed" />
          <Row label="Subtotal" value={bill.subtotal} />
          {bill.discount > 0 && <Row label={`Discount (${bill.discountReason})`} value={-bill.discount} muted />}
          {bill.loyaltyValue > 0 && <Row label={`Loyalty (${bill.loyaltyPoints} pts)`} value={-bill.loyaltyValue} muted />}
          {bill.packing > 0 && <Row label="Packing" value={bill.packing} />}
          {bill.delivery > 0 && <Row label="Delivery" value={bill.delivery} />}
          {bill.taxes.map((t) => (
            <Row key={`${t.label}${t.rateBp}`} label={`${t.label} @ ${pct(t.rateBp)}`} value={t.amount} muted />
          ))}
          {bill.serviceCharge > 0 && <Row label="Service charge (voluntary, guest opted in)" value={bill.serviceCharge} />}
          {bill.roundOff !== 0 && <Row label="Round off" value={bill.roundOff} muted />}
          <Row label="Total" value={bill.total} strong />
          {bill.paid > 0 && <Row label="Paid" value={bill.paid} muted />}
          {bill.status === "void" && <p className="text-sm text-red-700">Void: {bill.voidReason}</p>}
          {bill.payments.length > 0 && (
            <ul className="mt-2 space-y-0.5 text-xs text-muted-foreground">
              {bill.payments.map((p) => (
                <li key={p.id}>
                  {p.kind === "refund" ? "Refund · " : ""}
                  {MODE_LABEL[p.mode]} {formatINR(p.amount)} {p.reference && `· ${p.reference}`}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="grid content-start gap-4">
          {open && <CustomerBox bill={bill} order={order} cfg={cfg} perms={perms} />}
          {open && perms.discount && bill.taxMode !== "eco_9_5" && <DiscountBox bill={bill} cfg={cfg} perms={perms} />}
          {open && cfg.serviceChargeEnabled && bill.taxMode === "gst" && (
            <label className="flex items-start gap-2 rounded-lg border bg-stone-50 p-3 text-sm">
              <input type="checkbox" className="mt-0.5" checked={bill.serviceOptIn} onChange={(e) => act(serviceChargeAction, { billId: bill.id, optIn: e.target.checked })} />
              <span>
                Guest agreed to pay a voluntary service charge of {pct(cfg.serviceChargeBp)}.
                <span className="block text-xs text-muted-foreground">Never added by default (CCPA guidelines, 4 Jul 2022). Shown as a separate line with its own GST.</span>
              </span>
            </label>
          )}
          {open && perms.settle && due > 0 && <SettleBox key={`${bill.id}:${due}`} bill={bill} cfg={cfg} />}
          {(perms.reopen || perms.void) && bill.status !== "void" && (
            <div className="flex flex-wrap gap-2">
              {open && perms.reopen && (
                <Button variant="outline" size="sm" disabled={pending} onClick={() => setReopenOpen(true)}>
                  <RotateCcw /> Reopen to edit
                </Button>
              )}
              {perms.void && (
                <Button variant="ghost" size="sm" className="text-red-700" disabled={pending} onClick={() => setVoidOpen(true)}>
                  <XCircle /> Void{bill.paid ? " & refund" : ""}
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
      <ReasonDialog open={voidOpen} title={`Void bill ${bill.number}`} description="The number stays used (GST series). Payments are refunded in the same modes." reasons={cfg.reasons.void} confirmLabel="Void bill" destructive onClose={() => setVoidOpen(false)} onConfirm={(r) => { setVoidOpen(false); act(voidBillAction, { billId: bill.id, reason: r }); }} />
      <ReasonDialog open={reopenOpen} title="Reopen bill" description="Items can then be added or cancelled. The bill keeps the same number when printed again. Reopening is reported." reasons={["Guest added items", "Wrong item on bill", "Guest wants items removed", "Change in split"]} confirmLabel="Reopen" onClose={() => setReopenOpen(false)} onConfirm={(r) => { setReopenOpen(false); act(reopenBillAction, { billId: bill.id, reason: r }); }} />
    </section>
  );
}

function CustomerBox({ bill, order, cfg, perms }: { bill: Bill; order: OrderView; cfg: BillConfig; perms: BillPerms }) {
  const [act, actPending] = useAct();
  const hydrated = useHydrated();
  const pending = actPending || !hydrated;
  const [phone, setPhone] = React.useState(order.customer?.phone ?? "");
  const [name, setName] = React.useState(order.customer?.name ?? "");
  const [gstin, setGstin] = React.useState(bill.customerGstin);
  const [points, setPoints] = React.useState(String(bill.loyaltyPoints || ""));
  const c = bill.customerId && order.customer?.id === bill.customerId ? order.customer : null;
  return (
    <div className="grid gap-2 rounded-lg border p-3">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-stone-500 uppercase">
        <UserRound className="size-3.5" /> Guest (loyalty, e-bill, B2B GSTIN)
      </p>
      <div className="grid grid-cols-2 gap-2">
        <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="Mobile" aria-label="Guest mobile" className="h-9 rounded-md border px-2 text-sm" />
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Name" aria-label="Guest name" className="h-9 rounded-md border px-2 text-sm" />
        <input value={gstin} onChange={(e) => setGstin(e.target.value.toUpperCase())} placeholder="GSTIN (optional)" aria-label="Guest GSTIN" className="col-span-2 h-9 rounded-md border px-2 text-sm" />
      </div>
      <Button size="sm" variant="outline" disabled={pending} onClick={() => act(billCustomerAction, { billId: bill.id, phone, name, gstin })} data-testid="attach-guest">
        Save guest
      </Button>
      {c && cfg.loyalty.enabled && perms.settle && (
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">{c.points} pts available</span>
          <input value={points} onChange={(e) => setPoints(e.target.value.replace(/\D/g, ""))} placeholder="Points" aria-label="Points to redeem" className="h-8 w-20 rounded-md border px-2" />
          <Button size="sm" variant="outline" disabled={pending} onClick={() => act(redeemAction, { billId: bill.id, points: Number(points || 0) })}>
            Redeem
          </Button>
        </div>
      )}
    </div>
  );
}

function DiscountBox({ bill, cfg, perms }: { bill: Bill; cfg: BillConfig; perms: BillPerms }) {
  const [act, actPending] = useAct();
  const hydrated = useHydrated();
  const pending = actPending || !hydrated;
  const [kind, setKind] = React.useState<"pct" | "flat">("pct");
  const [value, setValue] = React.useState("");
  const [reason, setReason] = React.useState(bill.discountReason || cfg.reasons.discount[0]);
  return (
    <div className="grid gap-2 rounded-lg border p-3">
      <p className="text-xs font-semibold text-stone-500 uppercase">Discount {perms.maxDiscountPct != null && <span className="font-normal normal-case">(you can give up to {perms.maxDiscountPct}%)</span>}</p>
      <div className="flex gap-2">
        <select value={kind} onChange={(e) => setKind(e.target.value as "pct" | "flat")} className="h-9 rounded-md border px-2 text-sm" aria-label="Discount type">
          <option value="pct">%</option>
          <option value="flat">₹</option>
        </select>
        <input value={value} onChange={(e) => setValue(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" placeholder={kind === "pct" ? "e.g. 10" : "e.g. 50"} aria-label="Discount value" className="h-9 w-24 rounded-md border px-2 text-sm" />
        <select value={reason} onChange={(e) => setReason(e.target.value)} className="h-9 min-w-0 flex-1 rounded-md border px-2 text-sm" aria-label="Discount reason">
          {cfg.reasons.discount.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </div>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={pending || !value} onClick={() => act(discountAction, { billId: bill.id, kind, value: Number(value), reason })} data-testid="apply-discount">
          Apply
        </Button>
        {bill.discount > 0 && (
          <Button size="sm" variant="ghost" disabled={pending} onClick={() => act(discountAction, { billId: bill.id, kind: "flat", value: 0, reason: "" })}>
            Remove discount
          </Button>
        )}
      </div>
    </div>
  );
}

type TenderRow = { key: string; mode: "cash" | "upi" | "card" | "wallet" | "due"; amount: string; reference: string };

function SettleBox({ bill, cfg }: { bill: Bill; cfg: BillConfig }) {
  const [act, actPending] = useAct();
  const hydrated = useHydrated();
  const pending = actPending || !hydrated;
  const due = bill.total - bill.paid;
  const rupees = (p: number) => (p / 100).toFixed(2).replace(/\.00$/, "");
  const [rows, setRows] = React.useState<TenderRow[]>([{ key: "a", mode: "upi", amount: rupees(due), reference: "" }]);
  const [tendered, setTendered] = React.useState("");
  const [qr, setQr] = React.useState<{ link: string; data: string } | null>(null);
  const paise = (s: string) => Math.round(Number(s || 0) * 100);
  const sum = rows.reduce((s, r) => s + paise(r.amount), 0);
  const cashPart = rows.filter((r) => r.mode === "cash").reduce((s, r) => s + paise(r.amount), 0);
  const change = tendered ? paise(tendered) - cashPart : 0;
  const upiAmt = rows.filter((r) => r.mode === "upi").reduce((s, r) => s + paise(r.amount), 0);
  const link = cfg.upiId ? upiLink({ vpa: cfg.upiId, payee: cfg.upiPayee, amountPaise: upiAmt, note: `Bill ${bill.number}` }) : null;
  React.useEffect(() => {
    let alive = true;
    if (link) QRCode.toDataURL(link, { margin: 1, width: 220 }).then((d) => alive && setQr({ link, data: d })).catch(() => {});
    return () => {
      alive = false;
    };
  }, [link]);
  const quick = (mode: TenderRow["mode"]) => setRows([{ key: crypto.randomUUID(), mode, amount: rupees(due), reference: "" }]);
  const MODES: [TenderRow["mode"], React.ReactNode][] = [
    ["cash", <Banknote key="c" />],
    ["upi", <Smartphone key="u" />],
    ["card", <CreditCard key="d" />],
  ];
  return (
    <div className="grid gap-2 rounded-lg border-2 border-[var(--brand)]/40 p-3">
      <p className="text-xs font-semibold text-stone-500 uppercase">Settle · due {formatINR(due, { decimals: "always" })}</p>
      <div className="flex flex-wrap gap-2">
        {MODES.map(([m, icon]) => (
          <Button key={m} size="sm" disabled={pending} variant={rows.length === 1 && rows[0].mode === m ? "default" : "outline"} onClick={() => quick(m)} data-testid={`pay-${m}`}>
            {icon} {MODE_LABEL[m]}
          </Button>
        ))}
      </div>
      {rows.map((r) => (
        <div key={r.key} className="flex gap-2">
          <select value={r.mode} onChange={(e) => setRows((x) => x.map((y) => (y.key === r.key ? { ...y, mode: e.target.value as TenderRow["mode"] } : y)))} className="h-9 rounded-md border px-2 text-sm" aria-label="Payment mode">
            {(["cash", "upi", "card", "wallet", "due"] as const).map((m) => (
              <option key={m} value={m}>
                {MODE_LABEL[m]}
              </option>
            ))}
          </select>
          <input value={r.amount} onChange={(e) => setRows((x) => x.map((y) => (y.key === r.key ? { ...y, amount: e.target.value.replace(/[^\d.]/g, "") } : y)))} inputMode="decimal" aria-label="Amount" className="h-9 w-24 rounded-md border px-2 text-sm" />
          {r.mode !== "cash" && r.mode !== "due" && <input value={r.reference} onChange={(e) => setRows((x) => x.map((y) => (y.key === r.key ? { ...y, reference: e.target.value } : y)))} placeholder="Ref / UTR" aria-label="Reference" className="h-9 min-w-0 flex-1 rounded-md border px-2 text-sm" />}
          {rows.length > 1 && (
            <Button variant="ghost" size="icon-sm" aria-label="Remove payment" onClick={() => setRows((x) => x.filter((y) => y.key !== r.key))}>
              <Trash2 />
            </Button>
          )}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" onClick={() => setRows((x) => [...x, { key: crypto.randomUUID(), mode: "cash", amount: rupees(Math.max(0, due - sum)), reference: "" }])}>
          <Plus /> Split payment
        </Button>
        {cashPart > 0 && (
          <label className="flex items-center gap-1.5 text-sm">
            Cash given
            <input value={tendered} onChange={(e) => setTendered(e.target.value.replace(/[^\d.]/g, ""))} inputMode="decimal" className="h-8 w-20 rounded-md border px-2" aria-label="Cash given" />
            {tendered && <span className={cn("font-semibold", change < 0 ? "text-red-600" : "text-emerald-700")}>{change < 0 ? `short ${formatINR(-change)}` : `change ${formatINR(change)}`}</span>}
          </label>
        )}
      </div>
      {qr && qr.link === link && (
        <div className="flex items-center gap-3 rounded-lg bg-stone-50 p-2">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr.data} alt={`UPI QR for ${formatINR(upiAmt)}`} className="size-28 rounded bg-white" />
          <p className="text-xs text-muted-foreground">
            <QrCode className="mb-1 size-4" /> Guest scans to pay {formatINR(upiAmt)} to {cfg.upiId}. Confirm the credit on your UPI app before settling.
          </p>
        </div>
      )}
      {sum !== due && <p className="text-xs text-red-600">Payments add up to {formatINR(sum)}; bill due is {formatINR(due)}.</p>}
      <Button size="lg" disabled={pending || sum !== due} onClick={() => act(settleAction, { billId: bill.id, tenders: rows.map((r) => ({ mode: r.mode, amount: paise(r.amount), reference: r.reference })) })} data-testid="settle">
        Settle {formatINR(due)}
      </Button>
    </div>
  );
}

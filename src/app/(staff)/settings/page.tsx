import type { Metadata } from "next";
import Link from "next/link";
import { asc } from "drizzle-orm";
import { getDb } from "@/db";
import { floors, outlets, stations, tables } from "@/db/schema";
import { requirePage } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { getSettings, type SettingKey, DEFAULT_SETTINGS } from "@/lib/settings";
import { FIELD_META } from "@/lib/settings-meta";
import { llmConfig } from "@/server/ai";
import { cn } from "@/lib/utils";
import { PageHeader, Section } from "@/components/kit";
import { ActionForm, Field, SelectField, SubmitButton, TextField } from "@/components/form";
import { Button } from "@/components/ui/button";
import { floorAction, outletAction, saveSettingsAction, stationAction, tableAction } from "@/actions/settings";

export const metadata: Metadata = { title: "Settings" };

const TABS: { key: string; label: string; owner: boolean }[] = [
  { key: "brand", label: "Brand", owner: true },
  { key: "billing", label: "Billing & GST", owner: true },
  { key: "taxGroups", label: "Tax groups", owner: true },
  { key: "outlets", label: "Outlets", owner: true },
  { key: "floor", label: "Floors & tables", owner: false },
  { key: "stations", label: "Stations & printers", owner: false },
  { key: "ops", label: "Operations", owner: false },
  { key: "aggregators", label: "Swiggy / Zomato", owner: true },
  { key: "loyalty", label: "Loyalty", owner: true },
  { key: "reasons", label: "Reasons", owner: false },
  { key: "shifts", label: "Shifts", owner: false },
  { key: "templates", label: "WhatsApp templates", owner: false },
  { key: "ai", label: "AI", owner: true },
];

function GenericSection({ k, value }: { k: SettingKey; value: Record<string, unknown> }) {
  const def = DEFAULT_SETTINGS[k] as Record<string, unknown>;
  return (
    <ActionForm action={saveSettingsAction} className="grid max-w-3xl gap-3 sm:grid-cols-2">
      <input type="hidden" name="__key" value={k} />
      {Object.entries(def).map(([field, d]) => {
        const meta = FIELD_META[`${k}.${field}`] ?? { label: field };
        const v = value[field];
        if (typeof d === "boolean")
          return (
            <label key={field} className="flex items-start gap-2 text-sm sm:col-span-2">
              <input type="checkbox" name={field} defaultChecked={Boolean(v)} className="mt-1" />
              <span>
                {meta.label}
                {meta.hint && <span className="block text-xs text-muted-foreground">{meta.hint}</span>}
              </span>
            </label>
          );
        if (Array.isArray(d)) return <TextField key={field} label={meta.label} name={field} defaultValue={(v as string[]).join("\n")} rows={5} />;
        if (meta.kind === "select") return <SelectField key={field} label={meta.label} name={field} defaultValue={String(v)} options={meta.options!} className="sm:col-span-2" />;
        if (meta.kind === "textarea") return <TextField key={field} label={meta.label} name={field} defaultValue={String(v ?? "")} className="sm:col-span-2" />;
        if (meta.kind === "color") return <Field key={field} label={meta.label} name={field} type="color" defaultValue={String(v)} className="[&_input]:h-10 [&_input]:w-24" />;
        const shown = meta.kind === "rupees" ? (Number(v) / 100).toString() : meta.kind === "pct" ? (Number(v) / 100).toString() : String(v ?? "");
        return <Field key={field} label={meta.label} name={field} defaultValue={shown} hint={meta.hint} inputMode={typeof d === "number" ? "decimal" : undefined} />;
      })}
      <SubmitButton className="justify-self-start sm:col-span-2" data-testid="save-settings">
        Save
      </SubmitButton>
    </ActionForm>
  );
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await requirePage("settings.ops");
  const owner = can(user.role, "settings.manage");
  const sp = await searchParams;
  const tabs = TABS.filter((t) => owner || !t.owner);
  const tab = tabs.find((t) => t.key === sp.tab)?.key ?? tabs[0].key;
  const db = await getDb();
  const [cfg, outs, fls, tbls, sts] = await Promise.all([
    getSettings(db, ["brand", "billing", "taxGroups", "ops", "aggregators", "loyalty", "reasons", "shifts", "templates", "ai"]),
    db.select().from(outlets).orderBy(asc(outlets.createdAt)),
    db.select().from(floors).orderBy(asc(floors.sort)),
    db.select().from(tables).orderBy(asc(tables.sort)),
    db.select().from(stations).orderBy(asc(stations.code)),
  ]);
  const visibleOutlets = owner ? outs : outs.filter((o) => !user.outletId || o.id === user.outletId);
  return (
    <div className="grid gap-4">
      <PageHeader title="Settings" description="Everything that differs between restaurants lives here: brand, taxes, outlets, tables, printers, rules and messages." />
      <nav className="flex flex-wrap gap-1.5" aria-label="Settings sections">
        {tabs.map((t) => (
          <Link key={t.key} href={`/settings?tab=${t.key}`} className={cn("rounded-full border px-3 py-1.5 text-sm", tab === t.key ? "border-stone-900 bg-stone-900 text-white" : "bg-white hover:bg-stone-50")}>
            {t.label}
          </Link>
        ))}
      </nav>
      {["brand", "billing", "ops", "loyalty", "reasons", "templates", "ai"].includes(tab) && (
        <Section title={tabs.find((t) => t.key === tab)?.label}>
          {tab === "ai" && (
            <p className="mb-3 rounded-lg border bg-stone-50 p-3 text-sm">
              {llmConfig() ? "An OpenAI-compatible AI model is configured (AI_BASE_URL / AI_API_KEY / AI_MODEL)." : "No AI model is configured: every AI feature uses the built-in statistical engines (no cost). To add a model, set AI_BASE_URL, AI_API_KEY and AI_MODEL in the hosting environment."}
            </p>
          )}
          <GenericSection k={tab as SettingKey} value={cfg[tab as keyof typeof cfg] as Record<string, unknown>} />
        </Section>
      )}
      {tab === "taxGroups" && (
        <Section title="Tax groups" description="Each dish has a tax group. Restaurant service is GST 5% (CGST 2.5% + SGST 2.5%) without ITC; 18% only in 'specified premises' (hotels with rooms above ₹7,500/day). Liquor is outside GST: create a VAT group if you serve it. Confirm rates with your CA.">
          <ActionForm action={saveSettingsAction} className="grid gap-3">
            <input type="hidden" name="__key" value="taxGroups" />
            {[...cfg.taxGroups, { id: "", name: "", components: [] }].map((g, i) => (
              <div key={i} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[100px_1fr_repeat(3,minmax(0,1fr))]">
                <Field label="Id" name={`g${i}_id`} defaultValue={g.id} placeholder="new id" />
                <Field label="Name" name={`g${i}_name`} defaultValue={g.name} />
                {[0, 1, 2].map((k) => (
                  <div key={k} className="grid grid-cols-2 gap-1">
                    <Field label={`Component ${k + 1}`} name={`g${i}_c${k}_label`} defaultValue={g.components[k]?.label ?? ""} placeholder="CGST" />
                    <Field label="Rate %" name={`g${i}_c${k}_rate`} defaultValue={g.components[k] ? String(g.components[k].rateBp / 100) : ""} />
                  </div>
                ))}
              </div>
            ))}
            <SubmitButton className="justify-self-start">Save tax groups</SubmitButton>
          </ActionForm>
        </Section>
      )}
      {tab === "aggregators" && (
        <Section title="Swiggy / Zomato" description="Orders arrive through the signed webhook POST /api/aggregator/webhook (header x-signature = HMAC-SHA256 of the body with AGGREGATOR_WEBHOOK_SECRET), or the 'simulate' buttons on the Online page. Commission % is used for payout reconciliation.">
          <ActionForm action={saveSettingsAction} className="grid max-w-xl gap-3">
            <input type="hidden" name="__key" value="aggregators" />
            {(["swiggy", "zomato"] as const).map((p) => (
              <div key={p} className="grid grid-cols-2 items-end gap-3">
                <label className="flex items-center gap-2 text-sm capitalize">
                  <input type="checkbox" name={`${p}_enabled`} defaultChecked={cfg.aggregators[p].enabled} /> {p} enabled
                </label>
                <Field label="Commission %" name={`${p}_commissionPct`} defaultValue={String(cfg.aggregators[p].commissionPct)} />
              </div>
            ))}
            <SubmitButton className="justify-self-start">Save</SubmitButton>
          </ActionForm>
        </Section>
      )}
      {tab === "shifts" && (
        <Section title="Shifts">
          <ActionForm action={saveSettingsAction} className="grid max-w-2xl gap-2">
            <input type="hidden" name="__key" value="shifts" />
            {[...cfg.shifts, { id: "", name: "", start: "10:00", end: "18:00" }].map((s, i) => (
              <div key={i} className="grid grid-cols-4 gap-2">
                <Field label="Id" name={`s${i}_id`} defaultValue={s.id} placeholder="new" />
                <Field label="Name" name={`s${i}_name`} defaultValue={s.name} />
                <Field label="Start" name={`s${i}_start`} type="time" defaultValue={s.start} />
                <Field label="End" name={`s${i}_end`} type="time" defaultValue={s.end} />
              </div>
            ))}
            <SubmitButton className="justify-self-start">Save shifts</SubmitButton>
          </ActionForm>
        </Section>
      )}
      {tab === "outlets" && (
        <div className="grid gap-4 lg:grid-cols-2">
          {[...visibleOutlets, null].map((o) => (
            <Section key={o?.id ?? "new"} title={o ? o.name : "Add outlet"} description={o ? `Code ${o.code} · bills ${o.billPrefix}/YY-YY/00001` : "Creates a kitchen station, one floor and 4 tables to start."}>
              <ActionForm action={outletAction} className="grid gap-2 sm:grid-cols-2" resetOnSuccess={!o}>
                {o && <input type="hidden" name="id" value={o.id} />}
                <Field label="Name" name="name" defaultValue={o?.name} required />
                <div className="grid grid-cols-2 gap-2">
                  <Field label="Code" name="code" defaultValue={o?.code} required />
                  <Field label="Bill prefix" name="billPrefix" defaultValue={o?.billPrefix} required />
                </div>
                <Field label="Address" name="address" defaultValue={o?.address} className="sm:col-span-2" />
                <Field label="Phone" name="phone" defaultValue={o?.phone} />
                <Field label="GSTIN" name="gstin" defaultValue={o?.gstin} />
                <Field label="FSSAI licence no. (14 digits)" name="fssai" defaultValue={o?.fssai} />
                <Field label="FSSAI expiry" name="fssaiExpiry" type="date" defaultValue={o?.fssaiExpiry ?? ""} />
                <Field label="State code" name="stateCode" defaultValue={o?.stateCode ?? "09"} />
                <Field label="UPI ID for this outlet" name="upiId" defaultValue={o?.upiId} />
                {o && (
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="active" defaultChecked={o.active} /> Active
                  </label>
                )}
                <SubmitButton size="sm" className="justify-self-start sm:col-span-2">
                  {o ? "Save outlet" : "Add outlet"}
                </SubmitButton>
              </ActionForm>
            </Section>
          ))}
        </div>
      )}
      {tab === "floor" &&
        visibleOutlets.map((o) => (
          <Section key={o.id} title={`${o.name}: floors & tables`} actions={<Button asChild size="sm" variant="outline"><Link href={`/settings/qr?outlet=${o.id}`}>Print table QR stickers</Link></Button>}>
            <div className="grid gap-4 lg:grid-cols-2">
              {fls
                .filter((f) => f.outletId === o.id)
                .map((f) => (
                  <div key={f.id} className="rounded-lg border p-3">
                    <ActionForm action={floorAction} className="mb-2 flex items-end gap-2">
                      <input type="hidden" name="id" value={f.id} />
                      <Field label="Floor" name="name" defaultValue={f.name} />
                      <SubmitButton size="sm" variant="outline">
                        Rename
                      </SubmitButton>
                    </ActionForm>
                    <div className="grid gap-1">
                      {tbls
                        .filter((t) => t.floorId === f.id)
                        .map((t) => (
                          <ActionForm key={t.id} action={tableAction} className="grid grid-cols-[1fr_70px_70px_auto_auto] items-end gap-2">
                            <input type="hidden" name="id" value={t.id} />
                            <Field label="Table" name="name" defaultValue={t.name} />
                            <Field label="Seats" name="seats" defaultValue={String(t.seats)} />
                            <Field label="Order" name="sort" defaultValue={String(t.sort)} />
                            <label className="flex items-center gap-1 pb-2 text-xs">
                              <input type="checkbox" name="active" defaultChecked={t.active} /> On
                            </label>
                            <SubmitButton size="sm" variant="ghost">
                              Save
                            </SubmitButton>
                          </ActionForm>
                        ))}
                      <ActionForm action={tableAction} className="mt-2 grid grid-cols-[1fr_70px_auto] items-end gap-2" resetOnSuccess>
                        <input type="hidden" name="floorId" value={f.id} />
                        <Field label="New table" name="name" placeholder="T9" />
                        <Field label="Seats" name="seats" defaultValue="4" />
                        <SubmitButton size="sm">Add</SubmitButton>
                      </ActionForm>
                    </div>
                  </div>
                ))}
              <ActionForm action={floorAction} className="flex items-end gap-2 rounded-lg border border-dashed p-3" resetOnSuccess>
                <input type="hidden" name="outletId" value={o.id} />
                <Field label="Add floor / section" name="name" placeholder="Rooftop" />
                <SubmitButton size="sm">Add floor</SubmitButton>
              </ActionForm>
            </div>
          </Section>
        ))}
      {tab === "stations" &&
        visibleOutlets.map((o) => (
          <Section key={o.id} title={`${o.name}: kitchen stations & printers`} description="KOTs route by station code (dish → category → outlet default). Printing uses the browser on the device connected to that printer; 58 or 80 mm paper.">
            <div className="grid gap-2">
              {[...sts.filter((s) => s.outletId === o.id), null].map((s) => (
                <ActionForm key={s?.id ?? "new"} action={stationAction} className="grid grid-cols-2 items-end gap-2 md:grid-cols-[110px_1fr_1fr_80px_70px_auto_auto_auto]" resetOnSuccess={!s}>
                  {s && <input type="hidden" name="id" value={s.id} />}
                  <input type="hidden" name="outletId" value={o.id} />
                  <Field label="Code" name="code" defaultValue={s?.code} placeholder="BAR" />
                  <Field label="Name" name="name" defaultValue={s?.name} placeholder="Bar counter" />
                  <Field label="Printer" name="printerName" defaultValue={s?.printerName} />
                  <SelectField label="Paper" name="paperWidth" defaultValue={String(s?.paperWidth ?? 80)} options={[{ value: "80", label: "80 mm" }, { value: "58", label: "58 mm" }]} />
                  <Field label="Copies" name="copies" defaultValue={String(s?.copies ?? 1)} />
                  <label className="flex items-center gap-1 pb-2 text-xs">
                    <input type="checkbox" name="isDefault" defaultChecked={s?.isDefault} /> Default
                  </label>
                  {s ? (
                    <label className="flex items-center gap-1 pb-2 text-xs">
                      <input type="checkbox" name="active" defaultChecked={s.active} /> On
                    </label>
                  ) : (
                    <span />
                  )}
                  <SubmitButton size="sm" variant={s ? "ghost" : "default"}>
                    {s ? "Save" : "Add"}
                  </SubmitButton>
                </ActionForm>
              ))}
            </div>
          </Section>
        ))}
    </div>
  );
}

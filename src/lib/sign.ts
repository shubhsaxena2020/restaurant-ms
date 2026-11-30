import { createHmac, timingSafeEqual } from "node:crypto";

function baseSecret(): string {
  const s = process.env.AUTH_SECRET;
  if (s && s.length >= 32) return s;
  if (process.env.NODE_ENV === "production" && process.env.VERCEL) throw new Error("AUTH_SECRET must be set in production");
  return "dev-only-insecure-secret-change-me-0123456789";
}

export function hmac(purpose: string, data: string): string {
  return createHmac("sha256", `${purpose}:${baseSecret()}`).update(data).digest("base64url");
}

function safeEq(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/** Printed on the table's QR sticker: the table id plus a signature, so guests cannot order to other tables. */
export function tableToken(tableId: string): string {
  return `${tableId}.${hmac("qr-table", tableId).slice(0, 22)}`;
}

export function verifyTableToken(token: string): string | null {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{22})$/.exec(token);
  if (!m) return null;
  return safeEq(hmac("qr-table", m[1]).slice(0, 22), m[2]) ? m[1] : null;
}

/** Webhook signature (hex HMAC-SHA256 of the raw body), like integrators such as UrbanPiper send. */
export function webhookSecret(): string {
  return process.env.AGGREGATOR_WEBHOOK_SECRET || hmac("aggregator-webhook", "v1");
}

export function signWebhook(body: string, secret = webhookSecret()): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}

export function verifyWebhook(body: string, signature: string | null, secret = webhookSecret()): boolean {
  if (!signature || !/^[0-9a-f]{64}$/.test(signature)) return false;
  return safeEq(signWebhook(body, secret), signature);
}

/** Non-reversible short hash for rate limiting / abuse checks (never store raw guest IPs). */
export const ipHash = (ip: string) => hmac("ip", ip).slice(0, 16);

/** Guest e-bill link token: bill id + signature (only someone holding the link can open that bill). */
export function billToken(billId: string): string {
  return `${billId}.${hmac("e-bill", billId).slice(0, 22)}`;
}

export function verifyBillToken(token: string): string | null {
  const m = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{22})$/.exec(token);
  if (!m) return null;
  return safeEq(hmac("e-bill", m[1]).slice(0, 22), m[2]) ? m[1] : null;
}

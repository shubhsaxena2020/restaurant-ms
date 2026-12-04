/**
 * One-shot retry for idempotent database READS.
 *
 * Why: on serverless, frozen instances hold pooled connections until reclaimed, so a burst of
 * parallel requests can briefly exhaust the role's connection limit (Postgres 53300). That clears
 * within seconds-minutes; one short jittered retry rescues most reads. See docs/DB-CONNECTIONS.md.
 *
 * Only wrap pure reads. Never wrap writes or anything inside a transaction: a retry could repeat
 * a side effect. Non-transient errors (bad SQL, constraint, auth) are rethrown immediately.
 */
const TRANSIENT_CODES = new Set(["53300", "ECONNREFUSED", "ETIMEDOUT", "CONNECT_TIMEOUT", "ECONNRESET"]);

/** postgres-js errors carry `code`; drizzle may wrap them in `cause`. Walks the chain (bounded). */
export function isTransientDbError(e: unknown): boolean {
  let cur: unknown = e;
  for (let i = 0; i < 4 && cur && typeof cur === "object"; i++) {
    const code = (cur as { code?: unknown }).code;
    if (typeof code === "string" && TRANSIENT_CODES.has(code)) return true;
    cur = (cur as { cause?: unknown }).cause;
  }
  return false;
}

/** Short machine-readable reason for health endpoints. */
export function dbErrorKind(e: unknown): "too-many-connections" | "timeout" | "unreachable" {
  let cur: unknown = e;
  for (let i = 0; i < 4 && cur && typeof cur === "object"; i++) {
    const code = (cur as { code?: unknown }).code;
    if (code === "53300") return "too-many-connections";
    if (code === "ETIMEDOUT" || code === "CONNECT_TIMEOUT") return "timeout";
    cur = (cur as { cause?: unknown }).cause;
  }
  return "unreachable";
}

export type RetryOpts = { baseMs?: number; jitterMs?: number; sleep?: (ms: number) => Promise<void> };

/** Run an idempotent read; on a transient connection error wait 150-400 ms (jittered) and retry once. */
export async function withReadRetry<T>(fn: () => Promise<T>, opts: RetryOpts = {}): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (!isTransientDbError(e)) throw e;
    const { baseMs = 150, jitterMs = 250, sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)) } = opts;
    await sleep(baseMs + Math.random() * jitterMs);
    return await fn();
  }
}

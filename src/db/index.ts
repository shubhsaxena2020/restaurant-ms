import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { sql } from "drizzle-orm";
import * as schema from "./schema";
import { appDbUrl } from "./url";

export type DB = PostgresJsDatabase<typeof schema>;
export type Tx = Parameters<Parameters<DB["transaction"]>[0]>[0];
export type Executor = DB | Tx;

/**
 * Real Postgres only. There is deliberately NO in-memory fallback: on serverless every instance
 * would get its own copy of the data (the gym-ms lesson). Without a database URL the app refuses
 * to start its data layer and /api/health reports it.
 */
type Pg = ReturnType<typeof postgres>;
const g = globalThis as unknown as { __rmsDb?: Promise<DB>; __rmsPg?: { client: Pg; lastUsed: number } };

/** After this much idleness the pool is replaced rather than trusted (see getDb). */
const IDLE_RECYCLE_MS = 5_000;

export class DbNotConfiguredError extends Error {
  constructor() {
    super("No database configured. Set POSTGRES_URL (or DATABASE_URL).");
    this.name = "DbNotConfiguredError";
  }
}

export const dbConfigured = () => Boolean(appDbUrl());

async function create(): Promise<DB> {
  const url = appDbUrl();
  if (!url) throw new DbNotConfiguredError();
  const client = postgres(url, { max: Number(process.env.DB_POOL_MAX ?? 2), prepare: false, idle_timeout: 60, max_lifetime: 600, connect_timeout: 10, onnotice: () => {} });
  const t = performance.now();
  await client`select 1`;
  console.log(`perf db.connect ${Math.round(performance.now() - t)}ms`);
  g.__rmsPg = { client, lastUsed: Date.now() };
  return drizzle(client, { schema });
}

function connect(): Promise<DB> {
  if (!g.__rmsDb) {
    g.__rmsDb = create().catch((e) => {
      g.__rmsDb = undefined;
      throw e;
    });
  }
  return g.__rmsDb;
}

/**
 * Serverless instances are frozen between requests and pooled sockets can die while frozen; a
 * query on such a socket hangs until a TCP timeout. After IDLE_RECYCLE_MS without use the pool is
 * replaced (a fresh connection costs a few ms in the same region as the database).
 */
export async function getDb(): Promise<DB> {
  const pg = g.__rmsPg;
  if (pg && Date.now() - pg.lastUsed > IDLE_RECYCLE_MS) {
    pg.client.end({ timeout: 0 }).catch(() => {});
    g.__rmsPg = undefined;
    g.__rmsDb = undefined;
  }
  const db = await connect();
  if (g.__rmsPg) g.__rmsPg.lastUsed = Date.now();
  return db;
}

/**
 * Marks the pool as in use while a job longer than IDLE_RECYCLE_MS runs on it; without this the
 * next request would take it for idle and close it under the job.
 */
export async function keepPool<T>(job: () => Promise<T>): Promise<T> {
  const beat = setInterval(() => {
    if (g.__rmsPg) g.__rmsPg.lastUsed = Date.now();
  }, IDLE_RECYCLE_MS / 5);
  try {
    return await job();
  } finally {
    clearInterval(beat);
  }
}

/** Rows from db.execute() for both postgres-js (array) and PGlite ({ rows }). */
export function rowsOf<T>(res: unknown): T[] {
  return (Array.isArray(res) ? res : (res as { rows: T[] }).rows) as T[];
}

/** Atomic, concurrency-safe counter (KOT numbers, order tokens, bill numbers). */
export async function nextCounter(db: Executor, key: string): Promise<number> {
  const res = await db.execute(sql`INSERT INTO counters (key, value) VALUES (${key}, 1)
      ON CONFLICT (key) DO UPDATE SET value = counters.value + 1 RETURNING value`);
  return Number(rowsOf<{ value: number }>(res)[0].value);
}

export { schema };

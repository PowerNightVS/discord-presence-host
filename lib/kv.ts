import postgres from "postgres";
import { Redis } from "@upstash/redis";

/**
 * The tiny key/value + log surface the dashboard and worker share.
 * Backed by Postgres (Supabase/Neon/any) when DATABASE_URL is set, else Upstash Redis.
 */
export interface Kv {
  readonly backend: "postgres" | "upstash";
  get(key: string): Promise<string | null>;
  mget(keys: string[]): Promise<(string | null)[]>;
  set(key: string, value: string): Promise<void>;
  /** Atomic multi-key write. */
  setMany(entries: [string, string][]): Promise<void>;
  del(keys: string[]): Promise<void>;
  incr(key: string): Promise<number>;
  /** Append to the shared log (newest first on read), keeping at most `cap` entries. */
  pushLog(entry: string, cap: number): Promise<void>;
  /** Newest first. */
  readLog(limit: number): Promise<string[]>;
}

export class StoreUnavailableError extends Error {
  constructor(cause: unknown) {
    super(`Database unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = "StoreUnavailableError";
  }
}

// ------------------------------------------------------------------ Postgres

const LOG_LIST_KEY = "dph:log";

function postgresKv(url: string): Kv {
  // prepare:false keeps it compatible with transaction-mode poolers (Supabase Supavisor :6543, Neon pooler).
  const sql = postgres(url, {
    prepare: false,
    max: 3,
    idle_timeout: 20,
    connect_timeout: 10,
    ssl: /localhost|127\.0\.0\.1/.test(url) ? false : "require",
    onnotice: () => undefined,
  });
  return {
    backend: "postgres",
    async get(key) {
      const rows = await sql<{ value: string }[]>`select value from dph.kv where key = ${key}`;
      return rows[0]?.value ?? null;
    },
    async mget(keys) {
      const rows = await sql<{ key: string; value: string }[]>`select key, value from dph.kv where key = any(${keys})`;
      const m = new Map(rows.map((r) => [r.key, r.value]));
      return keys.map((k) => m.get(k) ?? null);
    },
    async set(key, value) {
      await sql`insert into dph.kv (key, value) values (${key}, ${value})
        on conflict (key) do update set value = excluded.value, updated_at = now()`;
    },
    async setMany(entries) {
      if (entries.length === 0) return;
      const rows = entries.map(([key, value]) => ({ key, value }));
      await sql`insert into dph.kv ${sql(rows, "key", "value")}
        on conflict (key) do update set value = excluded.value, updated_at = now()`;
    },
    async del(keys) {
      await sql`delete from dph.kv where key = any(${keys})`;
    },
    async incr(key) {
      const rows = await sql<{ value: string }[]>`insert into dph.kv (key, value) values (${key}, '1')
        on conflict (key) do update set value = ((dph.kv.value)::bigint + 1)::text, updated_at = now()
        returning value`;
      return Number(rows[0]?.value ?? 0);
    },
    async pushLog(entry, cap) {
      // One round-trip: insert, then trim everything older than the newest `cap`.
      await sql`with ins as (insert into dph.log (entry) values (${entry}) returning id)
        delete from dph.log where id <= (select id from ins) - ${cap}`;
    },
    async readLog(limit) {
      const rows = await sql<{ entry: string }[]>`select entry from dph.log order by id desc limit ${limit}`;
      return rows.map((r) => r.entry);
    },
  };
}

// ------------------------------------------------------------------ Upstash

function upstashKv(url: string, token: string): Kv {
  const r = new Redis({ url, token, automaticDeserialization: false, retry: { retries: 2 } });
  return {
    backend: "upstash",
    get: (key) => r.get<string>(key),
    mget: (keys) => r.mget<(string | null)[]>(...keys),
    async set(key, value) {
      await r.set(key, value);
    },
    async setMany(entries) {
      const m = r.multi();
      for (const [k, v] of entries) m.set(k, v);
      await m.exec();
    },
    async del(keys) {
      await r.del(...keys);
    },
    incr: (key) => r.incr(key),
    async pushLog(entry, cap) {
      const p = r.pipeline();
      p.lpush(LOG_LIST_KEY, entry);
      p.ltrim(LOG_LIST_KEY, 0, cap - 1);
      await p.exec();
    },
    readLog: (limit) => r.lrange<string>(LOG_LIST_KEY, 0, limit - 1),
  };
}

// ------------------------------------------------------------------ selection

let client: Kv | null = null;

export function kv(): Kv {
  if (client) return client;
  const pgUrl = process.env.DATABASE_URL ?? process.env.POSTGRES_URL;
  if (pgUrl) return (client = postgresKv(pgUrl));
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  if (url && token) return (client = upstashKv(url, token));
  throw new StoreUnavailableError("set DATABASE_URL (Postgres) or UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN");
}

/** Run a storage operation, converting any failure into StoreUnavailableError. */
export async function withKv<T>(fn: (k: Kv) => Promise<T>): Promise<T> {
  try {
    return await fn(kv());
  } catch (e) {
    if (e instanceof StoreUnavailableError) throw e;
    throw new StoreUnavailableError(e);
  }
}

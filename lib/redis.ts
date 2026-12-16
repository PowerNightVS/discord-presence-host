import { Redis } from "@upstash/redis";

let client: Redis | null = null;

export class RedisUnavailableError extends Error {
  constructor(cause: unknown) {
    super(`Redis unavailable: ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = "RedisUnavailableError";
  }
}

/** Upstash REST client. Values are stored as raw strings; we JSON-encode and zod-parse ourselves. */
export function redis(): Redis {
  if (client) return client;
  // UPSTASH_* when set by hand; KV_REST_API_* when injected by the Vercel Marketplace Upstash integration.
  const url = process.env.UPSTASH_REDIS_REST_URL ?? process.env.KV_REST_API_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN ?? process.env.KV_REST_API_TOKEN;
  if (!url || !token) {
    throw new RedisUnavailableError("Set UPSTASH_REDIS_REST_URL/UPSTASH_REDIS_REST_TOKEN (or KV_REST_API_URL/KV_REST_API_TOKEN)");
  }
  client = new Redis({ url, token, automaticDeserialization: false, retry: { retries: 2 } });
  return client;
}

/** Run a Redis operation, converting any failure into RedisUnavailableError. */
export async function withRedis<T>(fn: (r: Redis) => Promise<T>): Promise<T> {
  try {
    return await fn(redis());
  } catch (e) {
    if (e instanceof RedisUnavailableError) throw e;
    throw new RedisUnavailableError(e);
  }
}

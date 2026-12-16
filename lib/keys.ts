/** Every Redis key the app uses. Redis is the only channel between Vercel and the worker. */
export const K = {
  token: "dph:token", // AES-256-GCM ciphertext (see lib/crypto.ts)
  config: "dph:config", // desired presence (written by dashboard, read by worker)
  session: "dph:session", // worker connection state
  user: "dph:user", // connected Discord user
  lastBeat: "dph:lastBeat", // worker liveness + latency
  reconnects: "dph:reconnects", // counter
  tokenValid: "dph:tokenValid", // "true" | "false"
  log: "dph:log", // capped list, newest first
} as const;

export const LOG_CAP = 200;
/** A worker that has not written lastBeat for this long is considered gone. */
export const WORKER_STALE_MS = 90_000;

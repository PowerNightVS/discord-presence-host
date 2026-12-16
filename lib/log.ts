import { K, LOG_CAP } from "./keys";
import { withRedis } from "./redis";
import type { LogEntry, LogLevel } from "./schemas";

/**
 * Append an event to the shared console (dph:log, newest first, capped at 200)
 * and mirror it to stdout. Never pass a raw token here — use maskToken().
 * Redis failures are swallowed: logging must never break the caller.
 */
export async function pushLog(src: LogEntry["src"], level: LogLevel, msg: string): Promise<void> {
  const entry: LogEntry = { t: Date.now(), level, src, msg };
  const line = `[${new Date(entry.t).toISOString()}] ${src}/${level}: ${msg}`;
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
  try {
    await withRedis(async (r) => {
      const p = r.pipeline();
      p.lpush(K.log, JSON.stringify(entry));
      p.ltrim(K.log, 0, LOG_CAP - 1);
      await p.exec();
    });
  } catch (e) {
    console.error(`[log] could not write to Redis: ${e instanceof Error ? e.message : String(e)}`);
  }
}

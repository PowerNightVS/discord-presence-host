import { LOG_CAP } from "./keys";
import { withKv } from "./kv";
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
    await withKv((k) => k.pushLog(JSON.stringify(entry), LOG_CAP));
  } catch (e) {
    console.error(`[log] could not write to the database: ${e instanceof Error ? e.message : String(e)}`);
  }
}

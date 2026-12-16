import { K } from "../lib/keys";
import { withRedis } from "../lib/redis";
import { DEFAULT_CONFIG, PresenceConfigSchema, parseJson, type PresenceConfig } from "../lib/schemas";

export interface ConfigSnapshot {
  config: PresenceConfig;
  /** Encrypted token blob, or null if none saved. */
  tokenCipher: string | null;
  tokenValid: boolean | null;
}

export interface ConfigPollerHandlers {
  onSnapshot: (snap: ConfigSnapshot, prev: ConfigSnapshot | null) => void;
  onError: (err: Error) => void;
  /** Called after each successful poll so the caller can refresh liveness. */
  onPolled: () => void;
}

/**
 * Reads dph:config / dph:token / dph:tokenValid in one MGET every `intervalMs`
 * (default 20s). Redis outages are reported but never stop the loop; the
 * gateway keeps running on the last known config.
 */
export class ConfigPoller {
  private timer: NodeJS.Timeout | null = null;
  private prev: ConfigSnapshot | null = null;
  private failing = false;

  constructor(
    private readonly intervalMs: number,
    private readonly h: ConfigPollerHandlers,
  ) {}

  start(): void {
    void this.tick();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  /** Poll now (also used right after start-up). */
  async tick(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    try {
      const [cfg, token, valid] = await withRedis((r) => r.mget<(string | null)[]>(K.config, K.token, K.tokenValid));
      const snap: ConfigSnapshot = {
        config: parseJson(PresenceConfigSchema, cfg) ?? DEFAULT_CONFIG,
        tokenCipher: token ?? null,
        tokenValid: valid === "true" ? true : valid === "false" ? false : null,
      };
      if (this.failing) this.failing = false;
      const prev = this.prev;
      this.prev = snap;
      this.h.onSnapshot(snap, prev);
      this.h.onPolled();
    } catch (e) {
      if (!this.failing) this.h.onError(e instanceof Error ? e : new Error(String(e)));
      this.failing = true;
    } finally {
      this.timer = setTimeout(() => void this.tick(), this.intervalMs);
    }
  }
}

export function configChanged(a: PresenceConfig, b: PresenceConfig): boolean {
  return (
    a.status !== b.status ||
    a.activityStartedAt !== b.activityStartedAt ||
    JSON.stringify(a.activity) !== JSON.stringify(b.activity)
  );
}

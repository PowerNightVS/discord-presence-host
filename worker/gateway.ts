import { EventEmitter } from "node:events";
import WebSocket from "ws";
import { maskToken } from "../lib/crypto";
import type { DiscordUser, LogLevel, WorkerState } from "../lib/schemas";
import { DiscordUserSchema } from "../lib/schemas";
import { describePresence, op3, type PresencePayload } from "./presence";

/** Overridable only for local testing against a fake gateway. */
const GATEWAY_URL = process.env.DISCORD_GATEWAY_URL ?? "wss://gateway.discord.gg/?v=10&encoding=json";
const QUERY = "?v=10&encoding=json";
const IDENTIFY_MIN_GAP_MS = 6_000;
const PRESENCE_MIN_GAP_MS = 5_000;
const BACKOFF_MIN_MS = 1_000;
const BACKOFF_MAX_MS = 60_000;
const HARD_BACKOFF_MS = 120_000;
const CONNECT_TIMEOUT_MS = 15_000;

/** Close codes after which the session cannot be resumed. */
const NO_RESUME = new Set([4007, 4009, 4010, 4011, 4012, 4013, 4014]);

const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

interface GatewayPayload {
  op: number;
  d: unknown;
  s: number | null;
  t: string | null;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function parsePayload(raw: WebSocket.RawData): GatewayPayload | null {
  try {
    const text = Array.isArray(raw) ? Buffer.concat(raw).toString("utf8") : raw.toString();
    const v: unknown = JSON.parse(text);
    if (!isRecord(v) || typeof v.op !== "number") return null;
    return {
      op: v.op,
      d: v.d,
      s: typeof v.s === "number" ? v.s : null,
      t: typeof v.t === "string" ? v.t : null,
    };
  } catch {
    return null;
  }
}

const jitter = (ms: number, pct: number): number => Math.round(ms * (1 - pct + Math.random() * 2 * pct));

export interface GatewayEvents {
  state: [WorkerState];
  log: [LogLevel, string];
  ready: [{ user: DiscordUser; sessionId: string; connectedAt: number }];
  resumed: [];
  heartbeat: [number | null];
  reconnecting: [];
  invalidToken: [];
}

/**
 * Owns one Discord gateway connection for a user account.
 *
 * States: no_token → connecting → connected ⇄ reconnecting/backoff; token_invalid is terminal
 * until setToken() is called with a different token. The process never exits because of a socket
 * problem: every failure path ends in scheduleReconnect().
 */
export class GatewayClient extends EventEmitter<GatewayEvents> {
  private token: string | null = null;
  private ws: WebSocket | null = null;
  private state: WorkerState = "no_token";

  private seq: number | null = null;
  private sessionId: string | null = null;
  private resumeUrl: string | null = null;

  private heartbeatIntervalMs = 41_250;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private awaitingAck = false;
  private lastHeartbeatSentAt = 0;
  latencyMs: number | null = null;

  private lastIdentifyAt = 0;
  private attempt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private connectTimer: NodeJS.Timeout | null = null;
  private hardBackoffUntil = 0;
  nextRetryAt: number | null = null;

  private desired: PresencePayload | null = null;
  private lastPresenceSentAt = 0;
  private presenceTimer: NodeJS.Timeout | null = null;

  /** Bumped on every new socket so stale socket callbacks are ignored. */
  private generation = 0;
  private stopped = true;

  get currentState(): WorkerState {
    return this.state;
  }
  get currentSessionId(): string | null {
    return this.sessionId;
  }

  private setState(s: WorkerState): void {
    if (this.state === s) return;
    this.state = s;
    this.emit("state", s);
  }

  private log(level: LogLevel, msg: string): void {
    this.emit("log", level, msg);
  }

  // ---------------------------------------------------------------- public API

  /** Start (or restart from scratch) with a token. */
  setToken(token: string): void {
    const changed = token !== this.token;
    this.token = token;
    if (changed) {
      this.sessionId = null;
      this.seq = null;
      this.resumeUrl = null;
      this.attempt = 0;
      this.hardBackoffUntil = 0;
    }
    if (changed || this.stopped) {
      this.stopped = false;
      this.log("info", `token set (${maskToken(token)}), connecting`);
      this.teardown(1000);
      this.connect();
    }
  }

  /** Disconnect and wait for a new token. */
  clearToken(reason: WorkerState = "no_token"): void {
    this.stopped = true;
    this.token = null;
    this.sessionId = null;
    this.seq = null;
    this.teardown(1000);
    this.clearReconnect();
    this.setState(reason);
  }

  /** Desired presence; debounced to one op 3 per 5s, latest wins. */
  setPresence(p: PresencePayload): void {
    this.desired = p;
    this.flushPresence();
  }

  /** Close with a resumable code and resume immediately. */
  forceReconnect(): void {
    if (this.stopped || !this.token) return;
    this.log("warn", "force reconnect requested");
    this.attempt = 0;
    this.teardown(4000);
    this.emit("reconnecting");
    this.connect();
  }

  shutdown(): void {
    this.stopped = true;
    this.teardown(1000);
    this.clearReconnect();
  }

  // ---------------------------------------------------------------- connection

  private connect(): void {
    if (this.stopped || !this.token) return;
    this.clearReconnect();
    const resuming = Boolean(this.sessionId && this.seq !== null);
    const url = resuming && this.resumeUrl ? `${this.resumeUrl.replace(/\/?$/, "/")}${QUERY}` : GATEWAY_URL;
    const gen = ++this.generation;
    this.setState(resuming || this.attempt > 0 ? "reconnecting" : "connecting");
    this.log("info", `${resuming ? "resuming" : "connecting"} → ${new URL(url).host}`);

    let ws: WebSocket;
    try {
      ws = new WebSocket(url, { perMessageDeflate: false, handshakeTimeout: CONNECT_TIMEOUT_MS });
    } catch (e) {
      this.log("error", `socket create failed: ${e instanceof Error ? e.message : String(e)}`);
      this.scheduleReconnect(false);
      return;
    }
    this.ws = ws;
    // If HELLO never arrives, treat it as a dead connection.
    this.connectTimer = setTimeout(() => {
      if (gen === this.generation) {
        this.log("warn", "no HELLO within 15s");
        this.teardown(4000);
        this.scheduleReconnect(true);
      }
    }, CONNECT_TIMEOUT_MS);

    ws.on("message", (raw) => {
      if (gen !== this.generation) return;
      const p = parsePayload(raw);
      if (p) this.onPayload(p);
    });
    ws.on("error", (err) => {
      if (gen !== this.generation) return;
      this.log("warn", `socket error: ${err.message}`);
    });
    ws.on("close", (code, reasonBuf) => {
      if (gen !== this.generation) return;
      this.onClose(code, reasonBuf.toString());
    });
  }

  /** Close the current socket (if any) and stop timers for it. */
  private teardown(code: number): void {
    this.generation++;
    this.stopHeartbeat();
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.connectTimer = null;
    if (this.presenceTimer) clearTimeout(this.presenceTimer);
    this.presenceTimer = null;
    const ws = this.ws;
    this.ws = null;
    if (!ws) return;
    ws.removeAllListeners("message");
    ws.removeAllListeners("close");
    ws.on("error", () => undefined); // a late error on a dead socket must not crash the process
    try {
      if (ws.readyState === WebSocket.OPEN) ws.close(code);
      else if (ws.readyState === WebSocket.CONNECTING) ws.terminate();
    } catch {
      /* ignore */
    }
    if (code === 1000) {
      // A 1000 close invalidates the session on Discord's side.
      this.sessionId = null;
      this.seq = null;
    }
  }

  private send(payload: object): boolean {
    const ws = this.ws;
    if (!ws || ws.readyState !== WebSocket.OPEN) return false;
    try {
      ws.send(JSON.stringify(payload));
      return true;
    } catch (e) {
      this.log("warn", `send failed: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }

  // ---------------------------------------------------------------- inbound

  private onPayload(p: GatewayPayload): void {
    if (p.s !== null) this.seq = p.s;
    switch (p.op) {
      case 10:
        this.onHello(p.d);
        break;
      case 11:
        this.awaitingAck = false;
        this.latencyMs = Date.now() - this.lastHeartbeatSentAt;
        this.emit("heartbeat", this.latencyMs);
        break;
      case 1:
        this.sendHeartbeat(false);
        break;
      case 7:
        this.log("warn", "op 7 RECONNECT from Discord, resuming");
        this.teardown(4000);
        this.emit("reconnecting");
        this.connect();
        break;
      case 9: {
        const resumable = p.d === true;
        this.log("warn", `op 9 INVALID_SESSION (resumable=${resumable})`);
        if (!resumable) {
          this.sessionId = null;
          this.seq = null;
        }
        // Discord asks for a 1-5s wait before re-identifying.
        this.teardown(4000);
        this.clearReconnect();
        this.reconnectTimer = setTimeout(() => this.connect(), 1000 + Math.random() * 4000);
        break;
      }
      case 0:
        this.onDispatch(p.t, p.d);
        break;
      default:
        break;
    }
  }

  private onHello(d: unknown): void {
    if (this.connectTimer) clearTimeout(this.connectTimer);
    this.connectTimer = null;
    const interval = isRecord(d) && typeof d.heartbeat_interval === "number" ? d.heartbeat_interval : 41_250;
    this.heartbeatIntervalMs = interval;
    // First heartbeat immediately with d: null, then on interval ±10%.
    this.awaitingAck = false;
    this.lastHeartbeatSentAt = Date.now();
    this.send({ op: 1, d: null });
    this.awaitingAck = true;
    this.scheduleHeartbeat();

    if (this.sessionId && this.seq !== null && this.token) {
      this.send({ op: 6, d: { token: this.token, session_id: this.sessionId, seq: this.seq } });
    } else {
      void this.identify();
    }
  }

  private async identify(): Promise<void> {
    const wait = this.lastIdentifyAt + IDENTIFY_MIN_GAP_MS - Date.now();
    const gen = this.generation;
    if (wait > 0) {
      this.log("debug", `identify throttled ${wait}ms`);
      await new Promise((r) => setTimeout(r, wait));
      if (gen !== this.generation) return;
    }
    if (!this.token) return;
    this.lastIdentifyAt = Date.now();
    const presence = this.desired ?? { status: "online" as const, since: 0, activities: [], afk: false as const };
    this.send({
      op: 2,
      d: {
        token: this.token,
        capabilities: 125,
        properties: {
          os: "Windows",
          browser: "Chrome",
          device: "",
          system_locale: "en-US",
          browser_user_agent: BROWSER_UA,
          browser_version: "131.0.0.0",
          os_version: "10",
          referrer: "",
          referring_domain: "",
          release_channel: "stable",
          client_build_number: 350000,
        },
        presence: { status: presence.status, since: 0, activities: [], afk: false },
        compress: false,
      },
    });
    this.log("info", `IDENTIFY sent (${maskToken(this.token)})`);
  }

  private onDispatch(t: string | null, d: unknown): void {
    if (t === "READY" && isRecord(d)) {
      const user = DiscordUserSchema.safeParse(d.user);
      this.sessionId = typeof d.session_id === "string" ? d.session_id : null;
      this.resumeUrl = typeof d.resume_gateway_url === "string" ? d.resume_gateway_url : null;
      this.attempt = 0;
      this.nextRetryAt = null;
      this.setState("connected");
      const connectedAt = Date.now();
      if (user.success && this.sessionId) {
        this.emit("ready", { user: user.data, sessionId: this.sessionId, connectedAt });
      }
      this.log("ok", `READY as ${user.success ? user.data.username : "unknown"}`);
      this.lastPresenceSentAt = 0; // send config presence now
      this.flushPresence();
    } else if (t === "RESUMED") {
      this.attempt = 0;
      this.nextRetryAt = null;
      this.setState("connected");
      this.emit("resumed");
      this.log("ok", "RESUMED");
      this.lastPresenceSentAt = 0;
      this.flushPresence();
    }
  }

  // ---------------------------------------------------------------- heartbeat

  private scheduleHeartbeat(): void {
    this.stopHeartbeat();
    const tick = (): void => {
      this.sendHeartbeat(true);
      this.heartbeatTimer = setTimeout(tick, jitter(this.heartbeatIntervalMs, 0.1));
    };
    this.heartbeatTimer = setTimeout(tick, jitter(this.heartbeatIntervalMs, 0.1));
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) clearTimeout(this.heartbeatTimer);
    this.heartbeatTimer = null;
    this.awaitingAck = false;
  }

  private sendHeartbeat(checkZombie: boolean): void {
    if (checkZombie && this.awaitingAck) {
      this.log("warn", "heartbeat not ACKed — zombie connection, resuming");
      this.teardown(4000);
      this.scheduleReconnect(true);
      return;
    }
    this.lastHeartbeatSentAt = Date.now();
    if (this.send({ op: 1, d: this.seq })) this.awaitingAck = true;
  }

  // ---------------------------------------------------------------- presence

  private flushPresence(): void {
    if (!this.desired || this.state !== "connected") return;
    if (this.presenceTimer) return; // a send is already queued; it will pick up the latest
    const wait = this.lastPresenceSentAt + PRESENCE_MIN_GAP_MS - Date.now();
    const go = (): void => {
      this.presenceTimer = null;
      if (!this.desired || this.state !== "connected") return;
      if (this.send(op3(this.desired))) {
        this.lastPresenceSentAt = Date.now();
        this.log("ok", `presence → ${describePresence(this.desired)}`);
      }
    };
    if (wait <= 0) go();
    else this.presenceTimer = setTimeout(go, wait);
  }

  // ---------------------------------------------------------------- close/backoff

  private onClose(code: number, reason: string): void {
    this.stopHeartbeat();
    this.ws = null;
    const why = reason ? ` (${reason})` : "";
    if (code === 4004) {
      this.log("error", `close 4004 authentication failed${why} — token invalid, retries stopped`);
      this.stopped = true;
      this.sessionId = null;
      this.seq = null;
      this.setState("token_invalid");
      this.emit("invalidToken");
      return;
    }
    if (NO_RESUME.has(code)) {
      this.sessionId = null;
      this.seq = null;
    }
    if (code === 4008 || code === 4013) {
      this.hardBackoffUntil = Date.now() + HARD_BACKOFF_MS;
      this.log("error", `close ${code}${why} — hard backoff ${HARD_BACKOFF_MS / 1000}s`);
    } else {
      this.log("warn", `socket closed ${code}${why}`);
    }
    this.scheduleReconnect(true);
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.nextRetryAt = null;
  }

  /** Exponential 1s→60s with full jitter, no attempt cap. */
  private scheduleReconnect(countAsReconnect: boolean): void {
    if (this.stopped || !this.token) return;
    this.clearReconnect();
    const exp = Math.min(BACKOFF_MAX_MS, BACKOFF_MIN_MS * 2 ** this.attempt);
    let delay = Math.round(BACKOFF_MIN_MS / 2 + Math.random() * exp);
    if (this.attempt === 0) delay = Math.round(500 + Math.random() * 1000); // first retry is quick
    const hard = this.hardBackoffUntil - Date.now();
    if (hard > delay) delay = hard;
    this.attempt++;
    this.nextRetryAt = Date.now() + delay;
    this.setState("backoff");
    this.log("info", `reconnect #${this.attempt} in ${(delay / 1000).toFixed(1)}s`);
    if (countAsReconnect) this.emit("reconnecting");
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.nextRetryAt = null;
      this.connect();
    }, delay);
  }
}

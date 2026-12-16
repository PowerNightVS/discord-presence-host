import { createServer } from "node:http";
import { hostname } from "node:os";
import { decryptToken, maskToken } from "../lib/crypto";
import { K } from "../lib/keys";
import { pushLog } from "../lib/log";
import { withRedis } from "../lib/redis";
import type { LastBeat, LogLevel, Session, WorkerState } from "../lib/schemas";
import { ConfigPoller, configChanged, type ConfigSnapshot } from "./config";
import { GatewayClient } from "./gateway";
import { buildPresence } from "./presence";

const PORT = Number(process.env.PORT ?? 8080) || 8080;
const POLL_MS = Math.max(2_000, Number(process.env.CONFIG_POLL_MS ?? 20_000) || 20_000);
const HOST = process.env.FLY_MACHINE_ID ?? process.env.HOSTNAME ?? hostname();
const startedAt = Date.now();

const gw = new GatewayClient();
let connectedAt: number | null = null;
/** Ciphertext of the token that Discord rejected with 4004; we wait for a different one. */
let rejectedCipher: string | null = null;
let activeCipher: string | null = null;
let lastNonce: number | null = null;
let usingEnvToken = false;
/** Ciphertext we already failed to decrypt; logged once, not every poll. */
let undecryptableCipher: string | null = null;

const log = (level: LogLevel, msg: string): void => void pushLog("worker", level, msg);

/** Best-effort Redis write; a Redis outage must never take the gateway down. */
function bg(label: string, fn: Parameters<typeof withRedis>[0]): void {
  withRedis(fn).catch((e: unknown) => console.error(`[redis] ${label}: ${e instanceof Error ? e.message : String(e)}`));
}

function writeSession(state: WorkerState = gw.currentState): void {
  const s: Session = {
    state,
    sessionId: gw.currentSessionId,
    connectedAt: state === "connected" ? connectedAt : null,
    workerStartedAt: startedAt,
    latencyMs: gw.latencyMs,
    host: HOST,
    updatedAt: Date.now(),
    nextRetryAt: gw.nextRetryAt,
  };
  bg("session", (r) => r.set(K.session, JSON.stringify(s)));
}

function writeBeat(): void {
  const b: LastBeat = { at: Date.now(), latencyMs: gw.latencyMs };
  bg("lastBeat", (r) => r.set(K.lastBeat, JSON.stringify(b)));
}

// ------------------------------------------------------------------ gateway → Redis

gw.on("log", (level, msg) => {
  if (level === "debug") console.log(`[debug] ${msg}`);
  else log(level, msg);
});
gw.on("state", (s) => {
  if (s !== "connected") connectedAt = null;
  writeSession(s);
});
gw.on("ready", ({ user, sessionId, connectedAt: at }) => {
  connectedAt = at;
  bg("ready", async (r) => {
    const p = r.pipeline();
    p.set(K.user, JSON.stringify(user));
    p.set(K.tokenValid, "true");
    await p.exec();
  });
  writeSession("connected");
  console.log(`[worker] session ${sessionId.slice(0, 6)}… ready`);
});
gw.on("resumed", () => {
  connectedAt ??= Date.now();
  writeSession("connected");
});
gw.on("heartbeat", () => {
  writeBeat();
});
gw.on("reconnecting", () => {
  bg("reconnects", (r) => r.incr(K.reconnects));
});
gw.on("invalidToken", () => {
  rejectedCipher = activeCipher;
  bg("tokenValid", (r) => r.set(K.tokenValid, "false"));
  writeSession("token_invalid");
});

// ------------------------------------------------------------------ Redis → gateway

function applySnapshot(snap: ConfigSnapshot, prev: ConfigSnapshot | null): void {
  // Presence first so READY sends the right one.
  if (!prev || configChanged(prev.config, snap.config)) gw.setPresence(buildPresence(snap.config));

  // Token lifecycle.
  if (snap.tokenCipher) {
    usingEnvToken = false;
    if (snap.tokenCipher === rejectedCipher) {
      if (gw.currentState !== "token_invalid") gw.clearToken("token_invalid");
    } else if (snap.tokenCipher !== activeCipher && snap.tokenCipher !== undecryptableCipher) {
      try {
        const token = decryptToken(snap.tokenCipher);
        activeCipher = snap.tokenCipher;
        rejectedCipher = null;
        gw.setToken(token);
      } catch (e) {
        undecryptableCipher = snap.tokenCipher;
        log("error", `cannot decrypt stored token — is TOKEN_ENC_KEY the same as on Vercel? (${e instanceof Error ? e.message : ""})`);
      }
    }
  } else if (process.env.DISCORD_TOKEN && rejectedCipher !== "env") {
    if (!usingEnvToken) {
      usingEnvToken = true;
      activeCipher = "env";
      log("info", `no token in Redis, using DISCORD_TOKEN (${maskToken(process.env.DISCORD_TOKEN)})`);
      gw.setToken(process.env.DISCORD_TOKEN);
    }
  } else {
    const target: WorkerState = rejectedCipher === "env" ? "token_invalid" : "no_token";
    if (activeCipher !== null && activeCipher !== "env") log("warn", "token purged from dashboard — disconnecting");
    if (activeCipher !== "env") activeCipher = null;
    if (gw.currentState !== target) gw.clearToken(target);
  }

  // Force reconnect.
  if (lastNonce !== null && snap.config.reconnectNonce !== lastNonce) gw.forceReconnect();
  lastNonce = snap.config.reconnectNonce;
}

const poller = new ConfigPoller(POLL_MS, {
  onSnapshot: applySnapshot,
  onError: (e) => console.error(`[worker] Redis poll failed, keeping current connection: ${e.message}`),
  onPolled: () => {
    // Liveness for the dashboard even while idle; heartbeats also write this.
    writeBeat();
    writeSession();
  },
});

// ------------------------------------------------------------------ /healthz

const server = createServer((req, res) => {
  if (req.url === "/healthz" || req.url === "/") {
    const body = JSON.stringify({
      ok: true,
      state: gw.currentState,
      uptimeSec: Math.round((Date.now() - startedAt) / 1000),
      connectedForSec: connectedAt ? Math.round((Date.now() - connectedAt) / 1000) : null,
      latencyMs: gw.latencyMs,
    });
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(body);
    return;
  }
  res.writeHead(404).end();
});
server.on("error", (e) => console.error(`[healthz] ${e.message}`));
server.listen(PORT, () => console.log(`[worker] /healthz on :${PORT}, config poll ${POLL_MS}ms`));

// ------------------------------------------------------------------ process safety

process.on("unhandledRejection", (r) => console.error("[worker] unhandledRejection:", r instanceof Error ? r.message : r));
process.on("uncaughtException", (e) => console.error("[worker] uncaughtException (kept alive):", e.message));

let shuttingDown = false;
function shutdown(sig: string): void {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[worker] ${sig} received, closing gateway`);
  poller.stop();
  gw.shutdown();
  server.close();
  void pushLog("worker", "warn", `worker stopping (${sig})`).finally(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

// ------------------------------------------------------------------ boot

async function boot(): Promise<void> {
  log("info", `worker started on ${HOST}`);
  // A previous process that was connected means this start is a reconnect.
  try {
    const prev = await withRedis((r) => r.get<string>(K.session));
    if (prev && prev.includes('"connected"')) bg("reconnects", (r) => r.incr(K.reconnects));
  } catch {
    /* Redis down at boot: poller will keep retrying */
  }
  poller.start();
}
void boot();

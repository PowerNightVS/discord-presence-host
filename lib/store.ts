import { K, WORKER_STALE_MS } from "./keys";
import { withKv } from "./kv";
import {
  DEFAULT_CONFIG,
  DiscordUserSchema,
  LastBeatSchema,
  LogEntrySchema,
  PresenceConfigSchema,
  SessionSchema,
  parseJson,
  type DiscordUser,
  type LogEntry,
  type PresenceConfig,
  type SessionView,
} from "./schemas";

export async function getConfig(): Promise<PresenceConfig> {
  const raw = await withKv((k) => k.get(K.config));
  return parseJson(PresenceConfigSchema, raw) ?? DEFAULT_CONFIG;
}

export async function setConfig(cfg: PresenceConfig): Promise<void> {
  await withKv((k) => k.set(K.config, JSON.stringify(PresenceConfigSchema.parse(cfg))));
}

export async function getUser(): Promise<DiscordUser | null> {
  const raw = await withKv((k) => k.get(K.user));
  return parseJson(DiscordUserSchema, raw);
}

/** Save a validated token (ciphertext) and its user in one round-trip. */
export async function saveToken(cipher: string, user: DiscordUser): Promise<void> {
  await withKv((k) =>
    k.setMany([
      [K.token, cipher],
      [K.user, JSON.stringify(user)],
      [K.tokenValid, "true"],
    ]),
  );
}

export async function purgeToken(): Promise<void> {
  await withKv((k) => k.del([K.token, K.user, K.tokenValid, K.session]));
}

export async function getSessionView(): Promise<SessionView> {
  const [vals, rawLog] = await withKv((k) =>
    Promise.all([k.mget([K.token, K.tokenValid, K.session, K.lastBeat, K.reconnects, K.user, K.config]), k.readLog(200)]),
  );
  const [token, tokenValid, session, lastBeat, reconnects, user, config] = vals;
  const now = Date.now();
  const beat = parseJson(LastBeatSchema, lastBeat);
  const log: LogEntry[] = [];
  for (const line of rawLog) {
    const e = parseJson(LogEntrySchema, line);
    if (e) log.push(e);
  }
  return {
    now,
    hasToken: Boolean(token),
    tokenValid: tokenValid === "true" ? true : tokenValid === "false" ? false : null,
    workerAlive: beat !== null && now - beat.at < WORKER_STALE_MS,
    session: parseJson(SessionSchema, session),
    lastBeat: beat,
    reconnects: Number(reconnects ?? 0) || 0,
    user: parseJson(DiscordUserSchema, user),
    config: parseJson(PresenceConfigSchema, config) ?? DEFAULT_CONFIG,
    log,
  };
}

import { z } from "zod";

export const MAX_FIELD = 128;

/** Trim, then truncate to Discord's 128-char limit instead of rejecting. */
const field = z
  .string()
  .trim()
  .transform((s) => s.slice(0, MAX_FIELD));
const optField = field.optional();

export const StatusSchema = z.enum(["online", "idle", "dnd", "invisible"]);
export type Status = z.infer<typeof StatusSchema>;

export const ActivityKindSchema = z.enum(["playing", "streaming", "listening", "watching", "custom", "competing"]);
export type ActivityKind = z.infer<typeof ActivityKindSchema>;

export const STREAM_URL_RE = /^https:\/\/(www\.)?(twitch\.tv|youtube\.com|youtu\.be)\/\S+$/i;

export const ActivityInputSchema = z
  .object({
    kind: ActivityKindSchema,
    name: field.default(""),
    details: optField,
    state: optField,
    url: z.string().trim().max(512).optional(),
    /** Discord application (game) ID; makes the client render a real game card with icon. */
    applicationId: z.string().regex(/^\d{17,20}$/, "Application ID must be 17–20 digits").optional(),
    elapsed: z.boolean().default(false),
  })
  .superRefine((a, ctx) => {
    if (a.kind === "streaming" && a.name !== "" && !(a.url && STREAM_URL_RE.test(a.url))) {
      ctx.addIssue({ code: "custom", path: ["url"], message: "Streaming needs a twitch.tv or youtube.com URL" });
    }
    if (a.kind === "custom" && a.name === "" && !a.state) {
      // Empty custom status == clear activity; allowed.
    }
  });
export type ActivityInput = z.infer<typeof ActivityInputSchema>;

/** What the dashboard writes to dph:config and the worker applies. */
export const PresenceConfigSchema = z.object({
  status: StatusSchema,
  activity: ActivityInputSchema.nullable(),
  /** Set when the activity was applied; used for the "elapsed" timer. */
  activityStartedAt: z.number().int().nonnegative(),
  /** Bumped by "Force reconnect"; the worker reconnects when it changes. */
  reconnectNonce: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});
export type PresenceConfig = z.infer<typeof PresenceConfigSchema>;

export const DEFAULT_CONFIG: PresenceConfig = {
  status: "online",
  activity: null,
  activityStartedAt: 0,
  reconnectNonce: 0,
  updatedAt: 0,
};

export const PresenceRequestSchema = z.object({
  status: StatusSchema,
  activity: ActivityInputSchema.nullable(),
});

/** Strip what people commonly paste around a token: quotes, an "authorization:" label, a "Bearer " prefix. */
export function normalizeToken(raw: string): string {
  return raw
    .trim()
    .replace(/^authorization\s*:\s*/i, "")
    .replace(/^bearer\s+/i, "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .trim();
}

/** A hint when the value doesn't look like a Discord user token (≈70 chars, 3 dot-separated parts). Never echoes the value. */
export function tokenShapeHint(token: string): string | null {
  const parts = token.split(".").length;
  if (token.length <= 120 && parts === 3) return null;
  return `What you pasted doesn't look like a Discord user token: it is ${token.length} characters in ${parts} dot-separated part${parts === 1 ? "" : "s"}, but a user token is about 70 characters in 3 parts. Copy only the value of the "authorization" request header (see the README).`;
}

export const TokenRequestSchema = z.object({
  token: z
    .string()
    .transform(normalizeToken)
    .pipe(z.string()
    .min(20, "That does not look like a Discord token")
    .max(1000, "Token is longer than 1000 characters")
    .regex(/^[A-Za-z0-9._-]+$/, "Token contains invalid characters (spaces or symbols). Copy only the token value.")),
});

export const AuthRequestSchema = z.object({ password: z.string().min(1).max(256) });

export const SessionActionSchema = z.object({ action: z.literal("reconnect") });

export const DiscordUserSchema = z.object({
  id: z.string(),
  username: z.string(),
  global_name: z.string().nullable().optional(),
  discriminator: z.string().optional(),
  avatar: z.string().nullable().optional(),
});
export type DiscordUser = z.infer<typeof DiscordUserSchema>;

export const WorkerStateSchema = z.enum([
  "starting",
  "no_token",
  "connecting",
  "connected",
  "reconnecting",
  "backoff",
  "token_invalid",
]);
export type WorkerState = z.infer<typeof WorkerStateSchema>;

export const SessionSchema = z.object({
  state: WorkerStateSchema,
  sessionId: z.string().nullable(),
  connectedAt: z.number().nullable(),
  workerStartedAt: z.number(),
  latencyMs: z.number().nullable(),
  host: z.string(),
  updatedAt: z.number(),
  nextRetryAt: z.number().nullable(),
});
export type Session = z.infer<typeof SessionSchema>;

export const LastBeatSchema = z.object({ at: z.number(), latencyMs: z.number().nullable() });
export type LastBeat = z.infer<typeof LastBeatSchema>;

export const LogLevelSchema = z.enum(["info", "ok", "warn", "error", "debug"]);
export type LogLevel = z.infer<typeof LogLevelSchema>;

export const LogEntrySchema = z.object({
  t: z.number(),
  level: LogLevelSchema,
  src: z.enum(["worker", "api"]),
  msg: z.string(),
});
export type LogEntry = z.infer<typeof LogEntrySchema>;

/** Response of GET /api/session — shared by API and UI. */
export const SessionViewSchema = z.object({
  now: z.number(),
  hasToken: z.boolean(),
  tokenValid: z.boolean().nullable(),
  workerAlive: z.boolean(),
  session: SessionSchema.nullable(),
  lastBeat: LastBeatSchema.nullable(),
  reconnects: z.number(),
  user: DiscordUserSchema.nullable(),
  config: PresenceConfigSchema,
  log: z.array(LogEntrySchema),
});
export type SessionView = z.infer<typeof SessionViewSchema>;

/** Parse a JSON string with a schema; null on any failure. */
export function parseJson<T>(schema: z.ZodType<T>, raw: string | null | undefined): T | null {
  if (raw == null) return null;
  try {
    const r = schema.safeParse(JSON.parse(raw));
    return r.success ? r.data : null;
  } catch {
    return null;
  }
}

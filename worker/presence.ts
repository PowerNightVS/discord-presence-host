import type { ActivityInput, PresenceConfig, Status } from "../lib/schemas";
import { MAX_FIELD, STREAM_URL_RE } from "../lib/schemas";

/** Discord activity object as sent inside op 3. */
export interface GatewayActivity {
  name: string;
  type: 0 | 1 | 2 | 3 | 4 | 5;
  /** Lets the client resolve the real game name/icon. Never sent with type 4. No `assets`. */
  application_id?: string;
  url?: string;
  details?: string;
  state?: string;
  timestamps?: { start: number };
  emoji?: null;
}

export interface PresencePayload {
  since: number;
  activities: GatewayActivity[];
  status: Status;
  afk: false;
}

export interface Op3 {
  op: 3;
  d: PresencePayload;
}

const TYPE = { playing: 0, streaming: 1, listening: 2, watching: 3, custom: 4, competing: 5 } as const;

const clip = (s: string | undefined): string | undefined => {
  const v = s?.trim();
  return v ? v.slice(0, MAX_FIELD) : undefined;
};

/** Build one activity, or null when it should be cleared (empty name). */
export function buildActivity(a: ActivityInput, startedAt: number): GatewayActivity | null {
  const name = clip(a.name);
  if (a.kind === "custom") {
    const state = clip(a.state) ?? name;
    if (!state) return null;
    return { name: "Custom Status", type: 4, state, emoji: null };
  }
  if (!name) return null;
  if (a.kind === "streaming") {
    // Invalid URL degrades to "Playing" rather than sending a payload Discord ignores.
    const base: GatewayActivity = !a.url || !STREAM_URL_RE.test(a.url) ? { name, type: 0 } : { name, type: 1, url: a.url };
    if (a.applicationId) base.application_id = a.applicationId;
    return base;
  }
  const act: GatewayActivity = { name, type: TYPE[a.kind] };
  if (a.applicationId) act.application_id = a.applicationId;
  const details = clip(a.details);
  const state = clip(a.state);
  if (details) act.details = details;
  if (state) act.state = state;
  if (a.elapsed && startedAt > 0) act.timestamps = { start: startedAt };
  return act;
}

export function buildPresence(cfg: PresenceConfig): PresencePayload {
  const act = cfg.activity ? buildActivity(cfg.activity, cfg.activityStartedAt || Date.now()) : null;
  return { since: 0, activities: act ? [act] : [], status: cfg.status, afk: false };
}

export function op3(p: PresencePayload): Op3 {
  return { op: 3, d: p };
}

export function describePresence(p: PresencePayload): string {
  const a = p.activities[0];
  if (!a) return `${p.status}, no activity`;
  const verb = ["Playing", "Streaming", "Listening to", "Watching", "", "Competing in"][a.type];
  return a.type === 4 ? `${p.status}, custom "${a.state ?? ""}"` : `${p.status}, ${verb} ${a.name}`;
}

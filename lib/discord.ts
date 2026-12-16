import { DiscordUserSchema, type DiscordUser } from "./schemas";

export type VerifyResult =
  | { ok: true; user: DiscordUser }
  | { ok: false; reason: "invalid"; message: string }
  | { ok: false; reason: "rate_limited"; message: string; retryAfterSec: number }
  | { ok: false; reason: "upstream"; message: string };

/** Check a user token against GET /users/@me without storing anything. */
export async function verifyToken(token: string): Promise<VerifyResult> {
  let res: Response;
  try {
    res = await fetch("https://discord.com/api/v10/users/@me", {
      headers: { Authorization: token, "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
  } catch (e) {
    return { ok: false, reason: "upstream", message: `Could not reach Discord: ${e instanceof Error ? e.message : "network error"}` };
  }
  if (res.status === 401) {
    return { ok: false, reason: "invalid", message: "Discord says this token is invalid (HTTP 401). It may be expired, or not a user token. Copy a fresh one and try again." };
  }
  if (res.status === 403) {
    return {
      ok: false,
      reason: "upstream",
      message: "Discord refused the check (HTTP 403). This usually means Discord or Cloudflare blocked the server's request, not that the token is wrong. Wait a few minutes and try again.",
    };
  }
  if (res.status === 429) {
    const retry = Number(res.headers.get("retry-after") ?? "5");
    return { ok: false, reason: "rate_limited", message: "Discord rate-limited the check. Wait and retry.", retryAfterSec: Number.isFinite(retry) ? Math.ceil(retry) : 5 };
  }
  if (!res.ok) return { ok: false, reason: "upstream", message: `Discord returned HTTP ${res.status}` };
  const parsed = DiscordUserSchema.safeParse(await res.json().catch(() => null));
  if (!parsed.success) return { ok: false, reason: "upstream", message: "Unexpected response from Discord" };
  return { ok: true, user: parsed.data };
}

export function avatarUrl(user: DiscordUser): string {
  if (user.avatar) return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=128`;
  const idx = Number((BigInt(user.id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

export function userTag(user: DiscordUser): string {
  return user.discriminator && user.discriminator !== "0" ? `${user.username}#${user.discriminator}` : `@${user.username}`;
}

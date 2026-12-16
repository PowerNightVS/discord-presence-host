import { encryptToken, maskToken } from "@/lib/crypto";
import { guarded, json, readJson } from "@/lib/auth";
import { verifyToken } from "@/lib/discord";
import { pushLog } from "@/lib/log";
import { TokenRequestSchema, tokenShapeHint } from "@/lib/schemas";
import { purgeToken, saveToken } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Validate against Discord first; store nothing unless Discord accepts the token. */
export const POST = guarded(async (req) => {
  const parsed = TokenRequestSchema.safeParse(await readJson(req));
  if (!parsed.success) return json({ error: parsed.error.issues[0]?.message ?? "Invalid token" }, 400);
  const token = parsed.data.token;

  const result = await verifyToken(token);
  if (!result.ok) {
    await pushLog("api", "warn", `token ${maskToken(token)} (${token.length} chars) rejected: ${result.message}`);
    const hint = tokenShapeHint(token);
    if (result.reason === "invalid") return json({ error: hint ? `${result.message} ${hint}` : result.message }, 400);
    if (result.reason === "rate_limited") {
      return json({ error: result.message, retryAfterSec: result.retryAfterSec }, 429, { "retry-after": String(result.retryAfterSec) });
    }
    return json({ error: result.message }, 502);
  }

  await saveToken(encryptToken(token), result.user);
  await pushLog("api", "ok", `token ${maskToken(token)} verified for @${result.user.username}; worker will connect on next poll`);
  return json({ user: result.user });
});

export const DELETE = guarded(async () => {
  await purgeToken();
  await pushLog("api", "warn", "token purged");
  return json({ ok: true });
});

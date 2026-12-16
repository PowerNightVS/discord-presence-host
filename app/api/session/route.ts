import { guarded, json, readJson } from "@/lib/auth";
import { pushLog } from "@/lib/log";
import { SessionActionSchema } from "@/lib/schemas";
import { getConfig, getSessionView, setConfig } from "@/lib/store";

export const dynamic = "force-dynamic";

export const GET = guarded(async () => json(await getSessionView()));

/** { action: "reconnect" } bumps config.reconnectNonce; the worker reconnects on its next poll. */
export const POST = guarded(async (req) => {
  const parsed = SessionActionSchema.safeParse(await readJson(req));
  if (!parsed.success) return json({ error: "Unknown action" }, 400);
  const cfg = await getConfig();
  await setConfig({ ...cfg, reconnectNonce: Date.now(), updatedAt: Date.now() });
  await pushLog("api", "warn", "force reconnect requested");
  return json({ ok: true });
});

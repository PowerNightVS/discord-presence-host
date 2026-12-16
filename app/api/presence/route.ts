import { guarded, json, readJson } from "@/lib/auth";
import { pushLog } from "@/lib/log";
import { PresenceRequestSchema } from "@/lib/schemas";
import { getConfig, setConfig } from "@/lib/store";

export const dynamic = "force-dynamic";

export const GET = guarded(async () => json({ config: await getConfig() }));

export const POST = guarded(async (req) => {
  const parsed = PresenceRequestSchema.safeParse(await readJson(req));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return json({ error: issue ? `${issue.path.join(".") || "body"}: ${issue.message}` : "Invalid presence" }, 400);
  }
  const prev = await getConfig();
  const { status, activity } = parsed.data;
  const now = Date.now();
  const sameActivity = JSON.stringify(prev.activity) === JSON.stringify(activity);
  await setConfig({
    ...prev,
    status,
    activity: activity && activity.name === "" && !activity.state ? null : activity,
    // Keep the elapsed timer running when only the status changes.
    activityStartedAt: sameActivity && prev.activityStartedAt ? prev.activityStartedAt : now,
    updatedAt: now,
  });
  const label = activity && (activity.name || activity.state) ? `${activity.kind} "${activity.name || activity.state}"` : "no activity";
  await pushLog("api", "info", `presence saved: ${status}, ${label}`);
  return json({ ok: true });
});

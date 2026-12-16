import type { NextRequest } from "next/server";
import { checkPassword, clearAuthCookie, isAuthed, json, readJson, setAuthCookie } from "@/lib/auth";
import { AuthRequestSchema } from "@/lib/schemas";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  return json({ authed: isAuthed(req) });
}

export async function POST(req: NextRequest) {
  const parsed = AuthRequestSchema.safeParse(await readJson(req));
  if (!parsed.success) return json({ error: "Password required" }, 400);
  let ok: boolean;
  try {
    ok = checkPassword(parsed.data.password);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Server misconfigured" }, 500);
  }
  if (!ok) {
    await new Promise((r) => setTimeout(r, 600)); // slow down guessing
    return json({ error: "Wrong password" }, 401);
  }
  const res = json({ authed: true });
  setAuthCookie(res);
  return res;
}

export async function DELETE() {
  const res = json({ authed: false });
  clearAuthCookie(res);
  return res;
}

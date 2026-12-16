import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { StoreUnavailableError } from "./kv";

export const AUTH_COOKIE = "dph_auth";
const MAX_AGE_SEC = 30 * 24 * 60 * 60;

function password(): string {
  const p = process.env.APP_PASSWORD;
  if (!p || p.length < 8) throw new Error("APP_PASSWORD is missing or shorter than 8 characters");
  return p;
}

/** Cookie value: HMAC of a fixed label keyed by the password. Rotating APP_PASSWORD logs everyone out. */
function sessionValue(): string {
  return createHmac("sha256", password()).update("dph-session-v1").digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export function checkPassword(candidate: string): boolean {
  const a = createHmac("sha256", "dph-pw").update(candidate).digest();
  const b = createHmac("sha256", "dph-pw").update(password()).digest();
  return timingSafeEqual(a, b);
}

export function isAuthed(req: NextRequest): boolean {
  const c = req.cookies.get(AUTH_COOKIE)?.value;
  try {
    return Boolean(c) && safeEqual(c ?? "", sessionValue());
  } catch {
    return false;
  }
}

export function setAuthCookie(res: NextResponse): void {
  res.cookies.set(AUTH_COOKIE, sessionValue(), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE_SEC,
  });
}

export function clearAuthCookie(res: NextResponse): void {
  res.cookies.set(AUTH_COOKIE, "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: 0 });
}

export function json(body: unknown, status = 200, headers?: Record<string, string>): NextResponse {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store", ...headers } });
}

export const unauthorized = (): NextResponse => json({ error: "Not signed in" }, 401);

/** Wrap a handler: enforce the cookie gate and map Redis/config failures to clean JSON errors. */
export function guarded(handler: (req: NextRequest) => Promise<NextResponse>) {
  return async (req: NextRequest): Promise<NextResponse> => {
    if (!isAuthed(req)) return unauthorized();
    try {
      return await handler(req);
    } catch (e) {
      if (e instanceof StoreUnavailableError) {
        console.error(`[api] ${e.message}`);
        return json({ error: "Database is unreachable. Check DATABASE_URL (or the Upstash variables)." }, 503);
      }
      console.error(`[api] ${e instanceof Error ? e.message : String(e)}`);
      return json({ error: e instanceof Error ? e.message : "Internal error" }, 500);
    }
  };
}

/** Read and size-limit a JSON body. */
export async function readJson(req: NextRequest): Promise<unknown> {
  const text = await req.text();
  if (text.length > 8_192) throw new Error("Request body too large");
  try {
    return text ? (JSON.parse(text) as unknown) : {};
  } catch {
    return null;
  }
}

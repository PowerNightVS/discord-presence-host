import { guarded, json } from "@/lib/auth";
import { getUser } from "@/lib/store";

export const dynamic = "force-dynamic";

export const GET = guarded(async () => json({ user: await getUser() }));

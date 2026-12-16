"use client";

import type { SessionView } from "@/lib/schemas";
import { cn } from "@/lib/utils";
import { Button } from "./ui/button";

export type Conn = { tone: "green" | "amber" | "red" | "grey"; label: string };

export function connectionOf(v: SessionView | null): Conn {
  if (!v) return { tone: "grey", label: "Loading" };
  if (v.tokenValid === false || v.session?.state === "token_invalid") return { tone: "red", label: "Token invalid" };
  if (!v.workerAlive) return { tone: "grey", label: "No worker" };
  if (!v.hasToken) return { tone: "grey", label: "No token" };
  if (v.session?.state === "connected") return { tone: "green", label: "Connected" };
  return { tone: "amber", label: v.session?.state === "backoff" ? "Backing off" : "Reconnecting" };
}

const dot = { green: "bg-emerald-400", amber: "bg-amber-400 animate-pulse", red: "bg-red-500", grey: "bg-zinc-500" };
const pill = {
  green: "border-emerald-500/40 text-emerald-300",
  amber: "border-amber-500/40 text-amber-200",
  red: "border-red-500/50 text-red-300",
  grey: "border-border text-muted",
};

export function TopBar({ view, onReconnect, reconnecting, onLogout }: { view: SessionView | null; onReconnect: () => void; reconnecting: boolean; onLogout: () => void }) {
  const c = connectionOf(view);
  const latency = view?.lastBeat?.latencyMs ?? view?.session?.latencyMs ?? null;
  return (
    <header className="sticky top-0 z-10 flex h-12 items-center gap-3 border-b border-border bg-background/90 px-3 backdrop-blur sm:px-4">
      <span className="hidden font-semibold sm:inline">Presence Host</span>
      <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium", pill[c.tone])} data-testid="conn-pill">
        <span className={cn("size-2 rounded-full", dot[c.tone])} />
        {c.label}
      </span>
      <span className="font-mono text-xs text-muted" title="Gateway heartbeat round-trip">
        {latency !== null ? `${latency} ms` : "— ms"}
      </span>
      <div className="ml-auto flex items-center gap-2">
        <Button size="sm" variant="secondary" onClick={onReconnect} disabled={reconnecting || !view?.hasToken}>
          {reconnecting ? "Requested…" : "Force reconnect"}
        </Button>
        <Button size="sm" variant="ghost" onClick={onLogout}>
          Lock
        </Button>
      </div>
    </header>
  );
}

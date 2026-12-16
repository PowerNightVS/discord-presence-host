"use client";

import { useEffect, useRef, useState } from "react";
import type { LogEntry, SessionView } from "@/lib/schemas";
import { cn, formatDuration } from "@/lib/utils";

const levelColor: Record<LogEntry["level"], string> = {
  ok: "text-emerald-400",
  info: "text-sky-300",
  warn: "text-amber-300",
  error: "text-red-400",
  debug: "text-zinc-500",
};

function time(t: number): string {
  return new Date(t).toLocaleTimeString([], { hour12: false });
}

export function LiveConsole({ view }: { view: SessionView | null }) {
  const scroller = useRef<HTMLDivElement>(null);
  const [follow, setFollow] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const entries = view ? [...view.log].reverse() : []; // oldest → newest
  const last = entries.at(-1)?.t;
  useEffect(() => {
    const el = scroller.current;
    if (el && follow) el.scrollTop = el.scrollHeight;
  }, [last, follow]);

  const connectedAt = view?.session?.state === "connected" ? view.session.connectedAt : null;
  // Correct for clock skew between browser and server.
  const skew = view ? Date.now() - view.now : 0;

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <dl className="grid grid-cols-3 gap-1.5 text-xs">
        <Stat label="Uptime" value={connectedAt ? formatDuration(now - skew - connectedAt) : "—"} />
        <Stat label="Reconnects" value={String(view?.reconnects ?? 0)} />
        <Stat label="Last beat" value={view?.lastBeat ? `${formatDuration(now - skew - view.lastBeat.at)} ago` : "—"} />
      </dl>
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget;
          setFollow(el.scrollHeight - el.scrollTop - el.clientHeight < 24);
        }}
        className="min-h-[240px] flex-1 overflow-y-auto rounded-md border border-border bg-background p-2 font-mono text-[11px] leading-5"
        data-testid="console"
      >
        {entries.length === 0 && <div className="text-muted">No events yet.</div>}
        {entries.map((e, i) => (
          <div key={`${e.t}-${i}`} className="flex gap-2 whitespace-pre-wrap break-all">
            <span className="shrink-0 text-zinc-600">{time(e.t)}</span>
            <span className={cn("w-9 shrink-0 uppercase", levelColor[e.level])}>{e.level}</span>
            <span className="shrink-0 text-zinc-500">{e.src}</span>
            <span className="text-zinc-200">{e.msg}</span>
          </div>
        ))}
      </div>
      {!follow && (
        <button type="button" onClick={() => setFollow(true)} className="self-end text-[11px] text-accent hover:underline">
          Jump to latest ↓
        </button>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border bg-panel-2 px-2 py-1.5">
      <dt className="text-[10px] uppercase tracking-wide text-muted">{label}</dt>
      <dd className="truncate font-mono">{value}</dd>
    </div>
  );
}

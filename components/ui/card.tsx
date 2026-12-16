import * as React from "react";
import { cn } from "@/lib/utils";

export function Panel({ title, right, className, children }: { title: string; right?: React.ReactNode; className?: string; children: React.ReactNode }) {
  return (
    <section className={cn("flex min-h-0 flex-col rounded-lg border border-border bg-panel", className)}>
      <header className="flex h-9 shrink-0 items-center justify-between border-b border-border px-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted">{title}</h2>
        {right}
      </header>
      <div className="min-h-0 flex-1 p-3">{children}</div>
    </section>
  );
}

export function Notice({ tone, children }: { tone: "error" | "warn" | "ok" | "info"; children: React.ReactNode }) {
  const t = {
    error: "border-red-500/40 bg-red-500/10 text-red-300",
    warn: "border-amber-500/40 bg-amber-500/10 text-amber-200",
    ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
    info: "border-border bg-panel-2 text-muted",
  }[tone];
  return <div className={cn("rounded-md border px-2.5 py-1.5 text-xs", t)}>{children}</div>;
}

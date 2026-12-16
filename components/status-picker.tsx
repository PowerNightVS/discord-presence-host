"use client";

import type { Status } from "@/lib/schemas";
import { cn } from "@/lib/utils";

const OPTIONS: { value: Status; label: string; dot: string }[] = [
  { value: "online", label: "Online", dot: "bg-emerald-400" },
  { value: "idle", label: "Idle", dot: "bg-amber-400" },
  { value: "dnd", label: "Do Not Disturb", dot: "bg-red-500" },
  { value: "invisible", label: "Invisible", dot: "bg-zinc-500" },
];

export function StatusPicker({ value, onChange }: { value: Status; onChange: (s: Status) => void }) {
  return (
    <div role="radiogroup" aria-label="Status" className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
      {OPTIONS.map((o) => (
        <label
          key={o.value}
          className={cn(
            "flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs transition-colors",
            value === o.value ? "border-accent bg-accent/10 text-foreground" : "border-border text-muted hover:text-foreground",
          )}
        >
          <input type="radio" name="status" value={o.value} checked={value === o.value} onChange={() => onChange(o.value)} className="sr-only" />
          <span className={cn("size-2.5 rounded-full", o.dot)} />
          {o.label}
        </label>
      ))}
    </div>
  );
}

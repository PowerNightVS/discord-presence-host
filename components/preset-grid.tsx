"use client";

import { PRESETS, type Preset } from "@/lib/presets";

export function PresetGrid({ onPick }: { onPick: (p: Preset) => void }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {PRESETS.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => onPick(p)}
          className="rounded-full border border-border bg-panel-2 px-2.5 py-1 text-xs text-muted transition-colors hover:border-accent hover:text-foreground"
        >
          {p.label}
        </button>
      ))}
    </div>
  );
}

"use client";

import { MAX_FIELD, STREAM_URL_RE, type ActivityInput, type ActivityKind, type PresenceConfig, type Status } from "@/lib/schemas";
import type { Preset } from "@/lib/presets";
import { Input, Label, Select } from "./ui/input";

export interface Draft {
  status: Status;
  kind: ActivityKind;
  name: string;
  details: string;
  state: string;
  url: string;
  /** Optional Discord application ID; blank = plain-text card. */
  applicationId: string;
  elapsed: boolean;
}

export const EMPTY_DRAFT: Draft = { status: "online", kind: "playing", name: "", details: "", state: "", url: "", applicationId: "", elapsed: true };

export function draftFromConfig(c: PresenceConfig): Draft {
  const a = c.activity;
  return {
    status: c.status,
    kind: a?.kind ?? "playing",
    name: a?.name ?? "",
    details: a?.details ?? "",
    state: a?.state ?? "",
    url: a?.url ?? "",
    applicationId: a?.applicationId ?? "",
    elapsed: a?.elapsed ?? true,
  };
}

export function draftFromPreset(p: Preset, current: Draft): Draft {
  const a = p.activity;
  return {
    ...current,
    status: p.status,
    kind: a?.kind ?? "playing",
    name: a?.name ?? "",
    details: a?.details ?? "",
    state: a?.state ?? "",
    url: a?.url ?? "",
    applicationId: a?.applicationId ?? "",
    elapsed: a?.elapsed ?? false,
  };
}

/** Draft → request body. Empty name (and empty custom text) clears the activity. */
export function draftToActivity(d: Draft): ActivityInput | null {
  const name = d.kind === "custom" ? d.name.trim() || "Custom Status" : d.name.trim();
  if (d.kind === "custom" ? !d.state.trim() : !name) return null;
  return {
    kind: d.kind,
    name,
    details: d.details.trim() || undefined,
    state: d.state.trim() || undefined,
    url: d.kind === "streaming" ? d.url.trim() : undefined,
    applicationId: d.kind !== "custom" && d.applicationId.trim() ? d.applicationId.trim() : undefined,
    elapsed: d.elapsed,
  };
}

export const APP_ID_RE = /^\d{17,20}$/;

export function draftError(d: Draft): string | null {
  if (d.kind !== "custom" && d.applicationId.trim() && !APP_ID_RE.test(d.applicationId.trim())) return "Application ID must be 17–20 digits";
  if (d.kind === "streaming" && d.name.trim() && !STREAM_URL_RE.test(d.url.trim())) return "Streaming needs a https://twitch.tv/… or https://youtube.com/… URL";
  return null;
}

const KINDS: { value: ActivityKind; label: string }[] = [
  { value: "playing", label: "Playing" },
  { value: "streaming", label: "Streaming" },
  { value: "listening", label: "Listening to" },
  { value: "watching", label: "Watching" },
  { value: "competing", label: "Competing in" },
  { value: "custom", label: "Custom status" },
];

function Counter({ v }: { v: string }) {
  return <span className={v.length > MAX_FIELD ? "text-amber-300" : "text-muted/60"}>{v.length}/{MAX_FIELD}</span>;
}

export function ActivityForm({ draft, onChange }: { draft: Draft; onChange: (d: Draft) => void }) {
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => onChange({ ...draft, [k]: v });
  const custom = draft.kind === "custom";
  const streaming = draft.kind === "streaming";
  return (
    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
      <div>
        <Label htmlFor="kind">Activity type</Label>
        <Select id="kind" value={draft.kind} onChange={(e) => set("kind", e.target.value as ActivityKind)}>
          {KINDS.map((k) => (
            <option key={k.value} value={k.value}>
              {k.label}
            </option>
          ))}
        </Select>
      </div>
      {!custom && (
        <div>
          <Label htmlFor="name" className="flex justify-between">
            <span>Name</span> <Counter v={draft.name} />
          </Label>
          <Input id="name" value={draft.name} onChange={(e) => set("name", e.target.value)} placeholder="Valorant (empty = clear)" />
        </div>
      )}
      {!custom && (
        <div className="sm:col-span-2">
          <Label htmlFor="appid">Application ID (optional)</Label>
          <Input
            id="appid"
            inputMode="numeric"
            value={draft.applicationId}
            onChange={(e) => set("applicationId", e.target.value.replace(/[^\d]/g, ""))}
            placeholder="e.g. 700136079562375258"
            className="font-mono"
          />
          <p className="mt-1 text-[11px] text-muted">
            Makes the card render as the real game, with its icon and registry name. Leave blank to show the name as plain text.
            The name above should match the game&apos;s exact title.
          </p>
        </div>
      )}
      {!custom && !streaming && (
        <div>
          <Label htmlFor="details" className="flex justify-between">
            <span>Details</span> <Counter v={draft.details} />
          </Label>
          <Input id="details" value={draft.details} onChange={(e) => set("details", e.target.value)} placeholder="Competitive — Ascent" />
        </div>
      )}
      {!streaming && (
        <div className={custom ? "sm:col-span-1" : ""}>
          <Label htmlFor="state" className="flex justify-between">
            <span>{custom ? "Status text" : "State"}</span> <Counter v={draft.state} />
          </Label>
          <Input id="state" value={draft.state} onChange={(e) => set("state", e.target.value)} placeholder={custom ? "Working (empty = clear)" : "In a match"} />
        </div>
      )}
      {streaming && (
        <div>
          <Label htmlFor="url">Stream URL</Label>
          <Input id="url" value={draft.url} onChange={(e) => set("url", e.target.value)} placeholder="https://twitch.tv/you" />
        </div>
      )}
      {!custom && !streaming && (
        <label className="flex items-center gap-2 self-end pb-1.5 text-xs text-muted">
          <input type="checkbox" checked={draft.elapsed} onChange={(e) => set("elapsed", e.target.checked)} className="accent-[#5865f2]" />
          Show elapsed time
        </label>
      )}
    </div>
  );
}

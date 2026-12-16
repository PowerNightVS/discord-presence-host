"use client";

import { useState } from "react";
import { z } from "zod";
import { api, ApiError } from "./api";
import { Button } from "./ui/button";
import { Input, Label } from "./ui/input";

export function PasswordGate({ onAuthed }: { onAuthed: () => void }) {
  const [pw, setPw] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api("/api/auth", z.object({ authed: z.boolean() }), { method: "POST", body: { password: pw } });
      onAuthed();
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="grid min-h-dvh place-items-center p-4">
      <form onSubmit={submit} className="w-full max-w-xs rounded-lg border border-border bg-panel p-5">
        <div className="mb-4 flex items-center gap-2">
          <span className="size-2.5 rounded-full bg-accent" />
          <h1 className="text-sm font-semibold">Discord Presence Host</h1>
        </div>
        <Label htmlFor="pw">Password</Label>
        <Input id="pw" type="password" autoFocus autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <p className="mt-2 text-xs text-red-400">{err}</p>}
        <Button type="submit" className="mt-3 w-full" disabled={busy || !pw}>
          {busy ? "Checking…" : "Unlock"}
        </Button>
      </form>
    </div>
  );
}

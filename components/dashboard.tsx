"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { SessionViewSchema, type SessionView } from "@/lib/schemas";
import { ActivityForm, EMPTY_DRAFT, draftError, draftFromConfig, draftFromPreset, draftToActivity, type Draft } from "./activity-form";
import { api, ApiError, Ok } from "./api";
import { LiveConsole } from "./live-console";
import { PasswordGate } from "./password-gate";
import { PresetGrid } from "./preset-grid";
import { StatusPicker } from "./status-picker";
import { TokenForm } from "./token-form";
import { TopBar, connectionOf } from "./top-bar";
import { Button } from "./ui/button";
import { Notice, Panel } from "./ui/card";
import { Label } from "./ui/input";

const POLL_MS = 3000;

export function Dashboard() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [view, setView] = useState<SessionView | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [dirty, setDirty] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyMsg, setApplyMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [reconnecting, setReconnecting] = useState(false);
  const loadedConfig = useRef(false);

  useEffect(() => {
    api("/api/auth", z.object({ authed: z.boolean() }))
      .then((r) => setAuthed(r.authed))
      .catch(() => setAuthed(false));
  }, []);

  const refresh = useCallback(async () => {
    try {
      const v = await api("/api/session", SessionViewSchema);
      setView(v);
      setLoadErr(null);
      if (!loadedConfig.current) {
        loadedConfig.current = true;
        setDraft(draftFromConfig(v.config));
      }
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setAuthed(false);
      else setLoadErr(e instanceof Error ? e.message : "Could not load state");
    }
  }, []);

  useEffect(() => {
    if (!authed) return;
    void refresh();
    const id = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_MS);
    return () => clearInterval(id);
  }, [authed, refresh]);

  if (authed === null) return <div className="grid min-h-dvh place-items-center text-muted">Loading…</div>;
  if (!authed) return <PasswordGate onAuthed={() => setAuthed(true)} />;

  const editDraft = (d: Draft) => {
    setDraft(d);
    setDirty(true);
    setApplyMsg(null);
  };

  async function apply() {
    const err = draftError(draft);
    if (err) {
      setApplyMsg({ tone: "error", text: err });
      return;
    }
    setApplying(true);
    try {
      await api("/api/presence", Ok, { method: "POST", body: { status: draft.status, activity: draftToActivity(draft) } });
      setDirty(false);
      setApplyMsg({ tone: "ok", text: "Saved. The worker applies it on its next config poll." });
      void refresh();
    } catch (e) {
      setApplyMsg({ tone: "error", text: e instanceof ApiError ? e.message : "Could not save" });
    } finally {
      setApplying(false);
    }
  }

  async function forceReconnect() {
    setReconnecting(true);
    try {
      await api("/api/session", Ok, { method: "POST", body: { action: "reconnect" } });
      void refresh();
    } catch (e) {
      setLoadErr(e instanceof Error ? e.message : "Reconnect failed");
    } finally {
      setTimeout(() => setReconnecting(false), 5000);
    }
  }

  async function logout() {
    await fetch("/api/auth", { method: "DELETE" });
    setAuthed(false);
    setView(null);
    loadedConfig.current = false;
  }

  const conn = connectionOf(view);

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar view={view} onReconnect={forceReconnect} reconnecting={reconnecting} onLogout={logout} />
      {conn.tone === "red" && (
        <div className="border-b border-red-500/40 bg-red-500/15 px-4 py-2 text-xs text-red-200" role="alert">
          Discord rejected the token (4004). The worker has stopped retrying. Paste a new token to resume. Tokens die when you change your password, log out of all devices, or change 2FA.
        </div>
      )}
      {loadErr && (
        <div className="px-3 pt-3 sm:px-4">
          <Notice tone="warn">{loadErr}</Notice>
        </div>
      )}
      <main className="grid flex-1 gap-3 p-3 sm:p-4 lg:h-[calc(100dvh-3rem)] lg:grid-cols-[300px_minmax(0,1fr)_400px] lg:overflow-hidden">
        <Panel title="Account">
          <TokenForm user={view?.user ?? null} hasToken={view?.hasToken ?? false} tokenValid={view?.tokenValid ?? null} onChange={() => void refresh()} />
        </Panel>

        <Panel title="Presence" right={dirty ? <span className="text-[11px] text-amber-300">unsaved</span> : null} className="lg:overflow-y-auto">
          <div className="space-y-4">
            <div>
              <Label>Status</Label>
              <StatusPicker value={draft.status} onChange={(s) => editDraft({ ...draft, status: s })} />
            </div>
            <div>
              <Label>Presets</Label>
              <PresetGrid onPick={(p) => editDraft(draftFromPreset(p, draft))} />
            </div>
            <ActivityForm draft={draft} onChange={editDraft} />
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={apply} disabled={applying}>
                {applying ? "Applying…" : "Apply"}
              </Button>
              <Button variant="ghost" size="sm" onClick={() => editDraft({ ...draft, name: "", state: "", details: "" })}>
                Clear activity
              </Button>
            </div>
            {applyMsg && <Notice tone={applyMsg.tone}>{applyMsg.text}</Notice>}
            <p className="text-[11px] text-muted">
              Fields over 128 characters are truncated. Presence updates are rate-limited to one every 5 seconds; the latest one wins.
            </p>
          </div>
        </Panel>

        <Panel title="Live console" className="min-h-[360px]">
          <LiveConsole view={view} />
        </Panel>
      </main>
    </div>
  );
}

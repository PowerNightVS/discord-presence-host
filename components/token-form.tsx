"use client";

import { useState } from "react";
import { z } from "zod";
import { avatarUrl, userTag } from "@/lib/discord";
import { DiscordUserSchema, type DiscordUser } from "@/lib/schemas";
import { api, ApiError, Ok } from "./api";
import { Button } from "./ui/button";
import { Notice } from "./ui/card";
import { Input, Label } from "./ui/input";

export function TokenForm({ user, hasToken, tokenValid, onChange }: { user: DiscordUser | null; hasToken: boolean; tokenValid: boolean | null; onChange: () => void }) {
  const [token, setToken] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState<"verify" | "purge" | null>(null);
  const [msg, setMsg] = useState<{ tone: "error" | "ok"; text: string } | null>(null);

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy("verify");
    setMsg(null);
    try {
      const r = await api("/api/token", z.object({ user: DiscordUserSchema }), { method: "POST", body: { token } });
      setToken("");
      setMsg({ tone: "ok", text: `Verified as ${userTag(r.user)}. The worker connects on its next poll.` });
      onChange();
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "Verification failed" });
    } finally {
      setBusy(null);
    }
  }

  async function purge() {
    if (!confirm("Disconnect the account and delete the stored token?")) return;
    setBusy("purge");
    setMsg(null);
    try {
      await api("/api/token", Ok, { method: "DELETE" });
      setMsg({ tone: "ok", text: "Token deleted. The worker disconnects on its next poll." });
      onChange();
    } catch (e) {
      setMsg({ tone: "error", text: e instanceof ApiError ? e.message : "Purge failed" });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-3">
      {user && hasToken && (
        <div className="flex items-center gap-3 rounded-md border border-border bg-panel-2 p-2.5">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={avatarUrl(user)} alt="" className="size-10 rounded-full" />
          <div className="min-w-0">
            <div className="truncate font-medium">{user.global_name ?? user.username}</div>
            <div className="truncate font-mono text-xs text-muted">{userTag(user)}</div>
          </div>
        </div>
      )}

      {tokenValid === false && (
        <Notice tone="error">Discord rejected the stored token (close 4004). Retries are stopped. Paste a fresh token below.</Notice>
      )}

      <form onSubmit={verify} className="space-y-2" autoComplete="off">
        <Label htmlFor="token">{hasToken ? "Replace token" : "User token"}</Label>
        <div className="flex gap-1.5">
          <Input
            id="token"
            type={show ? "text" : "password"}
            value={token}
            onChange={(e) => setToken(e.target.value)}
            placeholder="Paste token"
            spellCheck={false}
            autoComplete="off"
            className="font-mono"
          />
          <Button variant="outline" size="md" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide token" : "Show token"}>
            {show ? "Hide" : "Show"}
          </Button>
        </div>
        <Button type="submit" className="w-full" disabled={busy !== null || token.trim().length < 20}>
          {busy === "verify" ? "Verifying…" : "Verify & Connect"}
        </Button>
      </form>

      {hasToken && (
        <Button variant="destructive" size="sm" className="w-full" onClick={purge} disabled={busy !== null}>
          {busy === "purge" ? "Purging…" : "Disconnect & purge"}
        </Button>
      )}

      {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}

      <p className="text-[11px] leading-relaxed text-muted">
        The token is checked against Discord, then stored AES-256-GCM encrypted. It is never shown again or written to logs.
      </p>
    </div>
  );
}

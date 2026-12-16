# Discord Presence Host

A private dashboard that keeps **your own** Discord account online 24/7 with a presence you choose:
status (online / idle / dnd / invisible) plus an activity such as "Playing Valorant".
It only sets presence. It does not read messages and does not auto-reply.

> ⚠️ **This is a self-bot.** Automating a user account breaks Discord's Terms of Service,
> even if it only sets presence. Discord can disable or terminate the account without warning.
> The browser-like identify payload does not make this safe. Use it only on an account you
> accept losing.

```
 ┌──────────────┐   writes config / token    ┌──────────────┐   polls every 20s   ┌──────────────────┐
 │  Dashboard   │ ─────────────────────────▶ │ Upstash Redis│ ◀─────────────────▶ │  Gateway worker  │ ⇄ wss://gateway.discord.gg
 │ (Next.js on  │ ◀───────────────────────── │   (dph:*)    │  writes state/log   │ (Docker/systemd/ │
 │   Vercel)    │   reads state, log, user   └──────────────┘                     │      pm2)        │
 └──────────────┘                                                                └──────────────────┘
```

The dashboard and the worker never talk to each other directly. Redis is the only channel between them,
so the worker runs anywhere that can make outbound HTTPS and WebSocket connections.

## Environment variables

| Variable | Dashboard (Vercel) | Worker | Notes |
|---|:-:|:-:|---|
| `DATABASE_URL` | ✅ | ✅ | **Recommended storage.** Postgres connection string for the `dph_app` role (see *Database*). Takes priority over Upstash |
| `UPSTASH_REDIS_REST_URL` | ✅ | ✅ | Alternative storage. Upstash console → your DB → REST API |
| `UPSTASH_REDIS_REST_TOKEN` | ✅ | ✅ | Same place. Use the read/write token |
| `KV_REST_API_URL` / `KV_REST_API_TOKEN` | auto | — | Injected when Upstash is connected through the Vercel Marketplace. Used if `UPSTASH_*` is unset. On the worker, set `UPSTASH_*` to the same values |
| `TOKEN_ENC_KEY` | ✅ | ✅ | **Must be identical on both sides.** `openssl rand -base64 32` |
| `APP_PASSWORD` | ✅ | — | Dashboard password (≥ 8 chars). Changing it signs everyone out |
| `PORT` | — | optional | `/healthz` port, default `8080` |
| `CONFIG_POLL_MS` | — | optional | Config poll interval, default `20000` (see *Latency* below) |
| `DISCORD_TOKEN` | — | optional | Fallback token if none was saved through the dashboard |
| `DISCORD_GATEWAY_URL` | — | test only | Points the worker at a fake gateway for local tests |

The Discord token is **not** an env var on Vercel. You paste it into the dashboard. It is checked
against `GET /users/@me` and stored only if Discord accepts it, encrypted with AES-256-GCM using
a key derived from `TOKEN_ENC_KEY` via HKDF-SHA256. Logs only ever show `token.slice(0, 8) + "…"`.

### Storage keys

`dph:token` (ciphertext) · `dph:config` · `dph:session` · `dph:user` · `dph:lastBeat` · `dph:reconnects` · `dph:tokenValid` · `dph:log` (capped at 200 entries).
In Postgres these are rows in `dph.kv`, and the log is the `dph.log` table. In Upstash they are Redis keys.

## Database

Postgres is the default storage. It works with Supabase, Neon or any Postgres 14+.

1. Run [`db/schema.sql`](db/schema.sql) once as the database owner (Supabase: **SQL Editor**). It creates a
   private `dph` schema (not exposed through Supabase's Data API), two tables with row-level security, and a
   `dph_app` login role that can only touch those two tables.
2. Give the role a password: `alter role dph_app with password '<random hex>';` (`openssl rand -hex 24`).
3. Build `DATABASE_URL` from the **transaction pooler** (Supabase: **Connect** → *Transaction pooler*, port 6543),
   with the user `dph_app.<project-ref>`:

   ```
   postgresql://dph_app.<project-ref>:<password>@aws-1-<region>.pooler.supabase.com:6543/postgres
   ```

4. Set the same `DATABASE_URL` on Vercel and on the worker.

**Why Supabase over Neon here:** the worker reads config every 20 s, so the database never idles. Neon's free plan
caps compute hours (≈100 CU-hours a month, about 16 days of always-on 0.25 CU). Supabase's free database has no
hours cap. A free Supabase project pauses after 7 days with **no** activity, which the worker prevents.

With Postgres you can lower `CONFIG_POLL_MS` to `5000` at no extra cost, so presence changes reach Discord in ≤ 10 s.

## Getting your token

1. Open <https://discord.com/app> in a desktop browser and log in.
2. Open DevTools (F12) → **Network** tab and filter by `api/v`.
3. Click any channel. Select a request to `discord.com/api/v9/...` and copy the **`authorization`** request header.
4. Paste it into the dashboard → **Verify & Connect**.

Treat the token like your password. Anyone who has it controls your account.

**The token dies when you** change your password, use "Log out of all devices", turn 2FA on or off,
or when Discord flags the session. The worker then gets close code `4004`, sets `tokenValid=false`,
shows a red banner and stops retrying. Paste a fresh token to resume (see *4004 recovery*).

## Deploy the dashboard (Vercel)

```bash
npm i -g vercel
```

```bash
vercel link
```

```bash
vercel env add UPSTASH_REDIS_REST_URL production
vercel env add UPSTASH_REDIS_REST_TOKEN production
vercel env add TOKEN_ENC_KEY production
vercel env add APP_PASSWORD production
```

```bash
vercel --prod
```

`.vercelignore` keeps `worker/`, `deploy/` and the `Dockerfile` out of the Vercel upload.

## Host the worker

It is the same `dist/worker.js` on every host. 

**Default: Vercel Daemons (public beta).** `vercel.json` declares a daemon named
`gateway` built from the root `Dockerfile`: 1 instance in `iad1`, 1 GiB, with a
`/healthz` liveness probe. It starts with every *production* deployment (never on
previews) and gets the project's env vars (`DATABASE_URL`, `TOKEN_ENC_KEY`), so there
is nothing else to set up. Logs appear in the project's Logs with source `daemon`.
Stop it by setting `instances` to `{ "iad1": 0 }` and deploying. Hobby counts every
hour the instance runs against the monthly Active CPU / Provisioned Memory quota;
when that runs out the daemon stops until the next month.

Other hosts, ranked by cost:

| Host | Cost | Effort | Notes |
|---|---|---|---|
| **Your own Raspberry Pi / PC** | Free | Low | Must stay powered on. Use systemd or pm2 |
| **Oracle Cloud Always Free** (Ampere A1 or E2.1.Micro VM) | Free | Medium | Card needed for sign-up, but Always Free resources are not charged. Use systemd |
| **Fly.io** | ~$2/mo (shared-cpu-1x, 256 MB) | Easiest | Needs a card. Docker image, restarts automatically |

Each host needs the worker env vars: `DATABASE_URL` (or the Upstash pair) and `TOKEN_ENC_KEY`.

### Option A: Fly.io

```bash
curl -L https://fly.io/install.sh | sh
```

```bash
fly auth login
```

```bash
fly launch --no-deploy --copy-config --config deploy/fly.toml --name <your-app-name>
```

```bash
fly secrets set --config deploy/fly.toml UPSTASH_REDIS_REST_URL=... UPSTASH_REDIS_REST_TOKEN=... TOKEN_ENC_KEY=...
```

```bash
fly deploy --config deploy/fly.toml --dockerfile Dockerfile --ha=false
```

```bash
fly logs --config deploy/fly.toml
```

`--ha=false` keeps it to **one** machine. Two workers would fight over the same account.
The `[checks]` block reports `/healthz` status. Restarts come from `[[restart]] policy = "always"`
and from the worker's own reconnect loop.

### Option B: Linux box with systemd (Oracle Cloud, Pi, PC)

Install Node 22 first, e.g. via [NodeSource](https://github.com/nodesource/distributions).

```bash
sudo useradd --system --home /opt/discord-host --shell /usr/sbin/nologin discordhost
```

```bash
git clone <your-repo-url> /tmp/dph && cd /tmp/dph && npm ci && npm run build:worker
```

```bash
sudo mkdir -p /opt/discord-host/dist && sudo cp dist/worker.js /opt/discord-host/dist/
```

```bash
sudo install -m 600 -o discordhost -g discordhost /dev/null /opt/discord-host/.env && sudoedit /opt/discord-host/.env
```

Put `UPSTASH_REDIS_REST_URL=...`, `UPSTASH_REDIS_REST_TOKEN=...` and `TOKEN_ENC_KEY=...` in that file, one per line.

```bash
sudo cp deploy/discord-host.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now discord-host
```

```bash
journalctl -u discord-host -f
```

To upgrade, rebuild and copy `dist/worker.js` again, then run `sudo systemctl restart discord-host`.

### Option C: pm2 (any OS with Node 22)

```bash
npm ci && npm run build:worker
```

Create `.env` in the repo root with the three worker variables, then:

```bash
npm i -g pm2
```

```bash
pm2 start deploy/ecosystem.config.js && pm2 save && pm2 startup
```

The config uses `max_restarts: 1000000`, not `0`. In pm2, `0` means "stop after the first crash".

### Option D: plain Docker

```bash
docker build -t discord-presence-host .
```

```bash
docker run -d --name dph --restart=always --env-file .env discord-presence-host
```

## How it behaves

- **Gateway.** Connects with JSON encoding, no compression and permessage-deflate off. On HELLO it sends op 1 with
  `d: null` straight away, then heartbeats every `heartbeat_interval` ±10%, echoing the latest `seq`. A
  heartbeat with no ACK is treated as a zombie connection: the worker closes it and resumes.
- **Identify** is sent at most once every 6 s. **Presence** (op 3) is sent at most once every 5 s; the latest change wins.
- **READY** writes `user`, `session` (`connectedAt`, `sessionId`) and then sends the configured presence. **RESUMED** re-sends it.
- **op 7** closes with 4000 and resumes. **op 9** resumes if `d === true`; otherwise it waits 1–5 s and identifies again.
- **Reconnects** back off exponentially from 1 s to 60 s with jitter, with no attempt cap. Each one increments `dph:reconnects`.
- **The process never exits because of a socket error.** Redis outages are logged; the gateway keeps running on the last known config.
- **`/healthz`** on `$PORT` returns `200 {"ok":true,"state":"connected","uptimeSec":…,"latencyMs":…}`.
- **Force reconnect** in the dashboard bumps `config.reconnectNonce`. The worker closes with 4000 and resumes on its next poll.

### Game cards (application IDs)

A bare `{"name":"Valorant","type":0}` renders a generic card with no icon. When the activity carries the
game's `application_id`, Discord resolves the real game card: icon, registry name and store art.
The worker sends `application_id` on Playing / Watching / Listening / Competing / Streaming activities.
It never sends it on custom status (type 4), and never sends `assets`, because game apps resolve their own art.

| Preset | `name` sent | application_id | Registry name (verified 2026-12-16) |
|---|---|---|---|
| Valorant | `VALORANT` | `700136079562375258` | VALORANT |
| Minecraft | `Minecraft` | `1402418491272986635` | Minecraft |
| Counter-Strike 2 | `Counter-Strike 2` | `1158877933042143272` | Counter-Strike 2 |
| League of Legends | `League of Legends` | `1402418696126992445` | League of Legends |
| GTA V | `Grand Theft Auto V Enhanced` | `1421192030440263791` | Grand Theft Auto V Enhanced |
| Spotify | `Spotify` | `207646673902501888` | StreamKit Overlay (the app Discord's own Spotify card uses) |

For GTA V Legacy, type the name `Grand Theft Auto V Legacy` with application ID `1402418714716143646`.

To check any ID: `curl https://discord.com/api/v9/applications/<id>/rpc`. The `name` field is the registry title.

- **`name` must match the real title exactly**, as the registry returns it. A mismatched name can show up as
  separate text on the card.
- **A wrong ID degrades quietly.** An unknown or bogus ID makes the card fall back to the literal `name` as plain
  text. Nothing errors and the activity is not dropped, so check a real client after adding a new ID.
- **Spotify cards are static.** They show "Listening to Spotify" with no real track, album art or moving
  play bar, even if you add a `sync_id`. Real Spotify presence comes only from Discord's Spotify account connection.
- The dashboard has a free-text **Application ID** field under the activity name, for games not in the presets.
  Leave it blank to show the name as plain text.

### Latency

The worker reads config every `CONFIG_POLL_MS` (default **20 s**, as specced). Worst case,
a new presence or token reaches Discord after **~20 s plus the 5 s presence debounce**. Set
`CONFIG_POLL_MS=5000` for ≤ 10 s. On Postgres that is free. On Upstash it costs about 4× the commands, roughly
520k per month for polling alone, which is over the free 500k/month.

## Close codes

| Code | Meaning | Worker action |
|---|---|---|
| 1000 / 1001 | Normal close | Reconnect (new session) |
| 1006 | Connection dropped | Resume with backoff |
| 4000 | Unknown error | Resume |
| 4001–4003, 4005 | Bad payload / not authenticated / already authenticated | Resume, or identify again |
| **4004** | **Authentication failed: token revoked or wrong** | **`tokenValid=false`, red banner, stop retrying** |
| 4007 | Invalid seq | Identify again |
| **4008** | **Rate limited** | **Hard backoff (120 s)** |
| 4009 | Session timed out | Identify again |
| 4010–4012 | Invalid shard / sharding required / invalid API version | Identify again with backoff |
| **4013** | Invalid intents | **Hard backoff (120 s)** |
| 4014 | Disallowed intents | Identify again with backoff |

### 4004 recovery

1. The pill turns red and the banner says the token was rejected. The worker stays up (`/healthz` reports `token_invalid`) but stops retrying.
2. Get a fresh token (see *Getting your token*). If you just changed your password or 2FA, log in again first.
3. Paste it → **Verify & Connect**. The dashboard checks it, stores it and sets `tokenValid=true`. The worker sees the new ciphertext on its next poll and identifies.

If 4004s keep coming back with fresh tokens, Discord has probably flagged the account. Stop.

## Local development

```bash
cp .env.example .env.local   # fill in values
```

```bash
npm run dev
```

```bash
npm run build:worker && node --env-file=.env.local dist/worker.js
```

```bash
npm run typecheck && npm run build
```

## Security notes

- The repo holds no secrets. `.env*`, `.vercel`, `dist` and `node_modules` are git-ignored.
- Every API route except `/api/auth` requires the `dph_auth` cookie: httpOnly, secure in production, sameSite=lax, 30 days. The cookie value is an HMAC derived from `APP_PASSWORD`.
- The token reaches the browser only as you type it. It is never returned by any API, never logged and never in the client bundle.
- Every request body is validated with zod. Activity fields over 128 characters are truncated. Streaming URLs must be twitch.tv or youtube.com.
- Run **one** worker. Two workers on one token fight each other and look suspicious to Discord.
